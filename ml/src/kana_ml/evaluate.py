"""Shared evaluation of trained models, so results of all models are comparable.

`compute_metrics` works on labels and predicted probabilities only, so online and
offline models are scored by exactly the same code. `evaluate_experiment` runs a
saved experiment (written by `kana_ml.train_online` or `kana_ml.train_offline`) on one split of its manifest
and stores everything next to the model:

    <experiment>/evaluation-<split>/
        metrics.json      overall and per-group metrics, timing, model size, limitations
        per_class.csv     precision / recall / F1 / support for each class
        confusion.csv     confusion matrix (rows: true class, columns: predicted)
        predictions.csv   one row per sample: true class, top-5 predictions, confidence
        confusion.png     confusion matrix plot      (only with matplotlib, `qc` extra)
        examples.png      correct and wrong examples (only with matplotlib)

Figures have no titles: captions are written in the report (LaTeX).

Command line:
    python -m kana_ml.evaluate <experiment dir> <source> [--split test] [--manifest split.json]
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import platform
import statistics
import sys
import time
from collections import Counter
from collections.abc import Callable, Sequence
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np

from kana_ml.class_set import ClassSet, load_class_set
from kana_ml.split import Manifest

EVALUATION_VERSION = "eval-v1"
HIRAGANA_LAST_ID = 45   # kana92-v1: ids 0-45 hiragana, 46-91 katakana
TOP_K = 5


def _wilson(correct: int, n: int, z: float = 1.96) -> tuple[float, float]:
    """95% confidence interval of a proportion (Wilson score; sensible also for small n)."""
    if n == 0:
        return (0.0, 0.0)
    p = correct / n
    centre = (p + z * z / (2 * n)) / (1 + z * z / n)
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return (max(0.0, centre - half), min(1.0, centre + half))


def _summary(y_true: np.ndarray, top: np.ndarray, n_classes: int) -> dict[str, Any]:
    """Accuracy, top-k and macro scores for one set of predictions (`top`: classes sorted by probability)."""
    pred = top[:, 0]
    correct = int((pred == y_true).sum())
    n = len(y_true)
    precision, recall, f1, support = _per_class(y_true, pred, n_classes)
    present = support > 0                      # macro averages over classes present in this set
    lo, hi = _wilson(correct, n)
    return {
        "n": n,
        "accuracy": correct / n if n else 0.0,
        "accuracy_95ci": [lo, hi],
        f"top{TOP_K}_accuracy": float((top[:, :TOP_K] == y_true[:, None]).any(axis=1).mean()) if n else 0.0,
        "macro_precision": float(precision[present].mean()) if present.any() else 0.0,
        "macro_recall": float(recall[present].mean()) if present.any() else 0.0,
        "macro_f1": float(f1[present].mean()) if present.any() else 0.0,
        "classes_present": int(present.sum()),
    }


def _per_class(y_true: np.ndarray, pred: np.ndarray, n_classes: int
               ) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    tp = np.bincount(y_true[pred == y_true], minlength=n_classes).astype(float)
    predicted = np.bincount(pred, minlength=n_classes).astype(float)
    support = np.bincount(y_true, minlength=n_classes).astype(float)
    precision = np.divide(tp, predicted, out=np.zeros(n_classes), where=predicted > 0)
    recall = np.divide(tp, support, out=np.zeros(n_classes), where=support > 0)
    f1 = np.divide(2 * precision * recall, precision + recall, out=np.zeros(n_classes), where=(precision + recall) > 0)
    return precision, recall, f1, support


def compute_metrics(y_true: Sequence[int], probs: np.ndarray, class_set: ClassSet,
                    groups: dict[str, Sequence[str]] | None = None) -> dict[str, Any]:
    """Metrics for predicted class probabilities `probs` (N, n_classes).

    `groups` maps a grouping name (e.g. "pointer_type", "writer") to one value per sample;
    overall metrics are also reported separately for each value.
    """
    y = np.asarray(y_true, dtype=int)
    probs = np.asarray(probs)
    n_classes = len(class_set)
    if probs.shape != (len(y), n_classes):
        raise ValueError(f"probs must have shape ({len(y)}, {n_classes}), got {probs.shape}")
    top = np.argsort(-probs, axis=1, kind="stable")
    pred = top[:, 0]

    precision, recall, f1, support = _per_class(y, pred, n_classes)
    confusion = np.zeros((n_classes, n_classes), dtype=int)
    np.add.at(confusion, (y, pred), 1)
    char = [c.character for c in class_set.classes]
    errors = [(int(a), int(b)) for a, b in zip(y, pred) if a != b]
    script = np.where(y <= HIRAGANA_LAST_ID, "hiragana", "katakana")

    by_group: dict[str, dict[str, Any]] = {"script": {}}
    for value in ("hiragana", "katakana"):
        idx = script == value
        if idx.any():
            by_group["script"][value] = _summary(y[idx], top[idx], n_classes)
    for name, values in (groups or {}).items():
        values = np.asarray(values)
        if len(values) != len(y):
            raise ValueError(f"group '{name}' has {len(values)} values for {len(y)} samples")
        by_group[name] = {str(v): _summary(y[values == v], top[values == v], n_classes) for v in sorted(set(values))}

    return {
        "overall": _summary(y, top, n_classes),
        "by_group": by_group,
        "errors": {
            "count": len(errors),
            "cross_script": sum(1 for a, b in errors if (a <= HIRAGANA_LAST_ID) != (b <= HIRAGANA_LAST_ID)),
            "top_confusions": [{"true": char[a], "predicted": char[b], "count": k}
                               for (a, b), k in Counter(errors).most_common(20)],
        },
        "per_class": [{"class_id": i, "character": char[i], "support": int(support[i]),
                       "precision": float(precision[i]), "recall": float(recall[i]), "f1": float(f1[i])}
                      for i in range(n_classes)],
        "confusion": confusion.tolist(),
    }


# --- running a saved experiment -------------------------------------------------------------

def _online_predictor(exp_dir: Path, config: dict[str, Any]) -> tuple[Any, Callable[[list[dict[str, Any]]], np.ndarray]]:
    import keras

    import kana_ml.online_model  # noqa: F401  (registers the custom layer for loading)
    from kana_ml.preprocessing import OnlineConfig, build_online_dataset

    pre = {k: v for k, v in config["preprocessing"].items() if k != "fingerprint"}
    pre["features"] = tuple(pre["features"])
    online = OnlineConfig(**pre)
    if online.fingerprint != config["preprocessing"]["fingerprint"]:
        raise ValueError("preprocessing config does not reproduce the fingerprint stored with the experiment")
    model = keras.models.load_model(exp_dir / "model.keras")

    def predict(samples: list[dict[str, Any]]) -> np.ndarray:
        X, mask = build_online_dataset(samples, online)
        return np.asarray(model.predict_on_batch({"points": X, "mask": mask}))  # compiled graph, as in serving

    return model, predict


def _offline_predictor(exp_dir: Path, config: dict[str, Any]) -> tuple[Any, Callable[[list[dict[str, Any]]], np.ndarray]]:
    import keras

    from kana_ml.rasterize import OfflineConfig, build_offline_dataset

    raster = OfflineConfig(**{k: v for k, v in config["preprocessing"].items() if k != "fingerprint"})
    if raster.fingerprint != config["preprocessing"]["fingerprint"]:
        raise ValueError("rasterization config does not reproduce the fingerprint stored with the experiment")
    model = keras.models.load_model(exp_dir / "model.keras")

    def predict(samples: list[dict[str, Any]]) -> np.ndarray:
        return np.asarray(model.predict_on_batch({"image": build_offline_dataset(samples, raster)}))

    return model, predict


PREDICTORS = {"online_bilstm": _online_predictor, "offline_cnn": _offline_predictor}


def _timing(predict: Callable[[list[dict[str, Any]]], np.ndarray], samples: list[dict[str, Any]],
            n: int = 100, warmup: int = 3) -> dict[str, Any]:
    """Time of one prediction (preprocessing + model, one sample at a time, as in the app)."""
    subset = samples[:n]
    for s in subset[:warmup]:
        predict([s])
    times = []
    for s in subset:
        t0 = time.perf_counter()
        predict([s])
        times.append((time.perf_counter() - t0) * 1000)
    times.sort()
    return {"samples_timed": len(times), "median_ms": round(statistics.median(times), 2),
            "p95_ms": round(times[min(len(times) - 1, int(0.95 * len(times)))], 2),
            "includes": "preprocessing + model, batch of 1, CPU/GPU as available"}


def _write_csv(path: Path, header: list[str], rows: list[list[Any]]) -> None:
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)


def evaluate_experiment(exp_dir: str | Path, samples: list[dict[str, Any]], manifest: Manifest,
                        split: str = "test", figures: bool = True) -> dict[str, Any]:
    """Evaluate a saved experiment on one manifest split and write the results next to it."""
    exp_dir = Path(exp_dir)
    config = json.loads((exp_dir / "config.json").read_text(encoding="utf-8"))
    kind = config.get("model")
    if kind not in PREDICTORS:
        raise ValueError(f"no evaluation runner for model type '{kind}' (known: {sorted(PREDICTORS)})")
    out = exp_dir / f"evaluation-{split}"
    out.mkdir(exist_ok=False)                          # never overwrite an earlier evaluation

    by_id = {s["sample_id"]: s for s in samples}
    ids = manifest.ids(split)
    missing = [i for i in ids if i not in by_id]
    if missing:
        raise ValueError(f"{len(missing)} samples of split '{split}' are missing in the source, e.g. {missing[:3]}")
    data = [by_id[i] for i in ids]
    labels = manifest.labels()
    y = np.array([labels[i] for i in ids], dtype=int)
    class_set = load_class_set()

    model, predict = PREDICTORS[kind](exp_dir, config)
    probs = np.concatenate([predict(data[i:i + 256]) for i in range(0, len(data), 256)])
    groups = {"pointer_type": [s["device"]["pointer_type"] for s in data],
              "writer": [s["writer_id"][:8] for s in data]}
    metrics = compute_metrics(y, probs, class_set, groups)

    train_counts = config.get("counts", {})
    result = {
        "evaluation_version": EVALUATION_VERSION,
        "experiment": exp_dir.name,
        "model": kind,
        "split": split,
        "created_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "class_set_version": class_set.version,
        "label_source": manifest.meta.get("label_source"),
        "dataset_fingerprint": manifest.meta.get("dataset_fingerprint"),
        **{k: v for k, v in metrics.items() if k not in ("per_class", "confusion")},
        "prediction_time": _timing(predict, data),
        "model_size": {"parameters": int(model.count_params()),
                       "file_bytes": (exp_dir / "model.keras").stat().st_size},
        "limitations": {
            "evaluated_samples": len(data),
            "evaluated_writers": len({s["writer_id"] for s in data}),
            "evaluated_classes": metrics["overall"]["classes_present"],
            "train_samples": train_counts.get("train"),
            "train_writers": train_counts.get("train_writers"),
            "pointer_types": sorted(set(groups["pointer_type"])),
            "manifest_warnings": config.get("manifest", {}).get("warnings", manifest.warnings),
        },
        "environment": {"python": sys.version.split()[0], "platform": platform.platform(),
                        "processor": platform.processor() or platform.machine()},
    }
    (out / "metrics.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    _write_csv(out / "per_class.csv", ["class_id", "character", "support", "precision", "recall", "f1"],
               [[c["class_id"], c["character"], c["support"], round(c["precision"], 4), round(c["recall"], 4),
                 round(c["f1"], 4)] for c in metrics["per_class"]])
    chars = [c.character for c in class_set.classes]
    _write_csv(out / "confusion.csv", ["true\\predicted", *chars],
               [[chars[i], *row] for i, row in enumerate(metrics["confusion"])])
    top = np.argsort(-probs, axis=1, kind="stable")[:, :TOP_K]
    _write_csv(out / "predictions.csv",
               ["sample_id", "pointer_type", "true_class", "predicted_class", "confidence", "correct", "top5"],
               [[s["sample_id"], s["device"]["pointer_type"], chars[t], chars[p[0]], round(float(probs[i, p[0]]), 4),
                 int(t == p[0]), " ".join(chars[k] for k in p)]
                for i, (s, t, p) in enumerate(zip(data, y, top))])
    if figures:
        try:
            from kana_ml import plotting
        except ImportError:
            pass                                       # matplotlib is optional
        else:
            plotting.plot_confusion(np.array(metrics["confusion"]), chars, out / "confusion.png")
            plotting.plot_examples(data, y, top[:, 0], chars, out / "examples.png")
    return result


def main(argv: list[str] | None = None) -> int:
    from kana_ml.samples import load_samples

    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("experiment", help="experiment directory written by kana_ml.train_online or kana_ml.train_offline")
    parser.add_argument("source", help="backend SQLite file, export directory or .jsonl file")
    parser.add_argument("--split", default="test", choices=("train", "val", "test"))
    parser.add_argument("--manifest", help="split manifest; default: the one recorded in the experiment config")
    parser.add_argument("--no-figures", action="store_true")
    args = parser.parse_args(argv)

    exp = Path(args.experiment)
    manifest_path = args.manifest or json.loads((exp / "config.json").read_text(encoding="utf-8"))["manifest"]["path"]
    result = evaluate_experiment(exp, load_samples(args.source).samples, Manifest.load(manifest_path),
                                 args.split, figures=not args.no_figures)
    o = result["overall"]
    print(f"{result['experiment']} [{args.split}] n={o['n']} accuracy={o['accuracy']:.3f} "
          f"(95% CI {o['accuracy_95ci'][0]:.3f}-{o['accuracy_95ci'][1]:.3f}) top{TOP_K}={o[f'top{TOP_K}_accuracy']:.3f} "
          f"macro-F1={o['macro_f1']:.3f} prediction={result['prediction_time']['median_ms']} ms")
    for name, values in result["by_group"].items():
        print(f"  by {name}: " + ", ".join(f"{v}={m['accuracy']:.3f} (n={m['n']})" for v, m in values.items()))
    print(f"saved {exp / f'evaluation-{args.split}'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
