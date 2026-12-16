"""Late fusion of the offline CNN and the online BiLSTM: a weighted average of their probabilities.

    p_fusion = w * p_CNN + (1 - w) * p_BiLSTM

The weight w is chosen on the validation split (lowest log-loss on a grid of 0, 0.05, ..., 1),
never on the test split, so the test result of the fusion stays a fair estimate.

    python -m kana_ml.fusion <study dir> <source> [--out <study>/fusion]

<study dir> is a directory written by `kana_ml.pipeline`; every seed N that has both main
runs (offline-cnn-sN, online-bilstm-sN) forms one pair. Written to --out (never overwritten):
    seeds.csv          per seed: chosen weight, validation and test accuracy, McNemar fusion vs CNN
    variants.csv       mean and SD over seeds: CNN, BiLSTM, fusion, fusion with w = 0.5, oracle
    pairs.csv          look-alike character pairs: how often each model confuses them
    tabela-fuzja.tex   the variants table for the report (LaTeX, booktabs)
    app.json           weight for the pair exported for the app (best validation accuracy per model)
    probabilities.npz  predicted probabilities of every run on val and test (for later analysis)
"""
from __future__ import annotations

import argparse
import json
import statistics
from pathlib import Path
from typing import Any

import numpy as np

from kana_ml.class_set import load_class_set
from kana_ml.compare import LOOKALIKE_PAIRS, _pct, _write_csv, _write_tex, mcnemar_exact
from kana_ml.evaluate import PREDICTORS
from kana_ml.split import Manifest

WEIGHT_GRID = tuple(round(0.05 * i, 2) for i in range(21))
OFFLINE_PREFIX, ONLINE_PREFIX = "offline-cnn-s", "online-bilstm-s"


def fuse(p_offline: np.ndarray, p_online: np.ndarray, weight: float) -> np.ndarray:
    """Weighted average of the two models' class probabilities (weight of the offline CNN)."""
    if not 0.0 <= weight <= 1.0:
        raise ValueError("weight must be in [0, 1]")
    return weight * np.asarray(p_offline) + (1.0 - weight) * np.asarray(p_online)


def log_loss(y: np.ndarray, probs: np.ndarray) -> float:
    return float(-np.mean(np.log(np.clip(probs[np.arange(len(y)), y], 1e-12, 1.0))))


def choose_weight(y: np.ndarray, p_offline: np.ndarray, p_online: np.ndarray,
                  grid: tuple[float, ...] = WEIGHT_GRID) -> float:
    """The grid weight with the lowest log-loss on (validation) labels y; ties go to the weight closest to 0.5."""
    return min(grid, key=lambda w: (round(log_loss(y, fuse(p_offline, p_online, w)), 9), abs(w - 0.5)))


def _accuracy(y: np.ndarray, probs: np.ndarray) -> float:
    return float((probs.argmax(axis=1) == y).mean())


def _main_runs(study: Path) -> dict[str, dict[int, Path]]:
    runs: dict[str, dict[int, Path]] = {OFFLINE_PREFIX: {}, ONLINE_PREFIX: {}}
    for path in sorted((study / "runs").iterdir()):
        for prefix in runs:
            seed = path.name[len(prefix):]
            if path.name.startswith(prefix) and seed.isdigit() and (path / "model.keras").exists():
                runs[prefix][int(seed)] = path
    return runs


def _probabilities(exp_dir: Path, data: list[dict[str, Any]]) -> np.ndarray:
    config = json.loads((exp_dir / "config.json").read_text(encoding="utf-8"))
    _, predict = PREDICTORS[config["model"]](exp_dir, config)
    return np.concatenate([predict(data[i:i + 256]) for i in range(0, len(data), 256)])


def _best_val(paths: dict[int, Path]) -> Path:
    return max(paths.values(),
               key=lambda p: json.loads((p / "summary.json").read_text(encoding="utf-8"))["best_val_accuracy"])


def evaluate_fusion(study: str | Path, samples: list[dict[str, Any]], out: str | Path | None = None) -> dict[str, Any]:
    study = Path(study)
    out = Path(out) if out else study / "fusion"
    runs = _main_runs(study)
    seeds = sorted(set(runs[OFFLINE_PREFIX]) & set(runs[ONLINE_PREFIX]))
    if not seeds:
        raise ValueError(f"{study} has no seed with both {OFFLINE_PREFIX}N and {ONLINE_PREFIX}N")
    out.mkdir(parents=True, exist_ok=False)

    manifest = Manifest.load(study / "split.json")
    labels = manifest.labels()
    by_id = {s["sample_id"]: s for s in samples}
    data = {split: [by_id[i] for i in manifest.ids(split)] for split in ("val", "test")}
    y = {split: np.array([labels[s["sample_id"]] for s in data[split]], dtype=int) for split in data}

    probs: dict[str, np.ndarray] = {}
    for prefix in runs:
        for path in runs[prefix].values():
            for split in data:
                probs[f"{path.name}-{split}"] = _probabilities(path, data[split])
                print(f"  {path.name} [{split}] {_accuracy(y[split], probs[f'{path.name}-{split}']):.3f}", flush=True)
    np.savez_compressed(out / "probabilities.npz", **probs)

    def pair(offline: Path, online: Path, split: str) -> tuple[np.ndarray, np.ndarray]:
        return probs[f"{offline.name}-{split}"], probs[f"{online.name}-{split}"]

    rows, results = [], []
    for seed in seeds:
        off, on = runs[OFFLINE_PREFIX][seed], runs[ONLINE_PREFIX][seed]
        w = choose_weight(y["val"], *pair(off, on, "val"))
        p_off, p_on = pair(off, on, "test")
        p_fused = fuse(p_off, p_on, w)
        yt = y["test"]
        ok_off, ok_on, ok_fused = (p.argmax(axis=1) == yt for p in (p_off, p_on, p_fused))
        only_fused, only_off = int((ok_fused & ~ok_off).sum()), int((ok_off & ~ok_fused).sum())
        r = {
            "seed": seed, "weight": w,
            "val_cnn": _accuracy(y["val"], pair(off, on, "val")[0]),
            "val_bilstm": _accuracy(y["val"], pair(off, on, "val")[1]),
            "val_fusion": _accuracy(y["val"], fuse(*pair(off, on, "val"), w)),
            "test_cnn": float(ok_off.mean()), "test_bilstm": float(ok_on.mean()), "test_fusion": float(ok_fused.mean()),
            "test_fusion_equal": _accuracy(yt, fuse(p_off, p_on, 0.5)),
            "test_oracle": float((ok_off | ok_on).mean()),
            "only_fusion": only_fused, "only_cnn": only_off, "p_value": mcnemar_exact(only_fused, only_off),
            "predicted": {"cnn": p_off.argmax(axis=1), "bilstm": p_on.argmax(axis=1), "fusion": p_fused.argmax(axis=1)},
        }
        results.append(r)
        rows.append([seed, w, *(round(r[k], 4) for k in ("val_cnn", "val_bilstm", "val_fusion", "test_cnn",
                     "test_bilstm", "test_fusion", "test_fusion_equal", "test_oracle")),
                     only_fused, only_off, f"{r['p_value']:.3g}"])
        print(f"seed {seed}: w={w:.2f}  CNN {r['test_cnn']:.3f}  BiLSTM {r['test_bilstm']:.3f}  "
              f"fusion {r['test_fusion']:.3f}  (only fusion {only_fused}, only CNN {only_off}, p = {r['p_value']:.3g})")
    _write_csv(out / "seeds.csv", ["seed", "weight_cnn", "val_cnn", "val_bilstm", "val_fusion", "test_cnn",
                                   "test_bilstm", "test_fusion", "test_fusion_w05", "test_oracle",
                                   "only_fusion_correct", "only_cnn_correct", "p_value_fusion_vs_cnn"], rows)

    variants = [("CNN (offline)", "test_cnn"), ("BiLSTM (online)", "test_bilstm"),
                ("Fuzja (waga z walidacji)", "test_fusion"), ("Fuzja (waga 0,5)", "test_fusion_equal"),
                ("Górna granica (któryś model trafia)", "test_oracle")]
    summary = {}
    for name, key in variants:
        values = [r[key] for r in results]
        summary[name] = (statistics.fmean(values), statistics.stdev(values) if len(values) > 1 else 0.0)
    _write_csv(out / "variants.csv", ["variant", "seeds", "accuracy_mean", "accuracy_sd"],
               [[name, len(results), round(m, 4), round(s, 4)] for name, (m, s) in summary.items()])
    _write_tex(out / "tabela-fuzja.tex", "lr", ["Wariant", "Dokładność top-1 [\\%]"],
               [[name, f"{_pct(m)} $\\pm$ {_pct(s)}"] for name, (m, s) in summary.items()])

    chars = [c.character for c in load_class_set().classes]
    index = {c: i for i, c in enumerate(chars)}
    pair_rows = []
    for a, b in LOOKALIKE_PAIRS:
        ia, ib = index[a], index[b]
        support = (y["test"] == ia) | (y["test"] == ib)
        if not support.any():
            continue
        other = np.where(y["test"] == ia, ib, ia)
        rates = [statistics.fmean(float(((r["predicted"][m] == other) & support).sum() / support.sum()) for r in results)
                 for m in ("bilstm", "cnn", "fusion")]
        pair_rows.append([f"{a}/{b}", int(support.sum()), *(round(x, 4) for x in rates)])
    _write_csv(out / "pairs.csv", ["pair", "test_samples", "BiLSTM (online)", "CNN (offline)", "Fuzja"], pair_rows)

    off_best, on_best = _best_val(runs[OFFLINE_PREFIX]), _best_val(runs[ONLINE_PREFIX])
    w_app = choose_weight(y["val"], *pair(off_best, on_best, "val"))
    p_app = fuse(*pair(off_best, on_best, "test"), w_app)
    app = {"offline_cnn": off_best.name, "online_bilstm": on_best.name, "weight_cnn": w_app,
           "val_accuracy": _accuracy(y["val"], fuse(*pair(off_best, on_best, "val"), w_app)),
           "test_accuracy": _accuracy(y["test"], p_app),
           "test_accuracy_cnn": _accuracy(y["test"], pair(off_best, on_best, "test")[0]),
           "test_accuracy_bilstm": _accuracy(y["test"], pair(off_best, on_best, "test")[1])}
    (out / "app.json").write_text(json.dumps(app, indent=2), encoding="utf-8")
    return {"variants": summary, "app": app}


def main(argv: list[str] | None = None) -> int:
    from kana_ml.samples import load_samples

    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("study", help="study directory written by kana_ml.pipeline")
    parser.add_argument("source", help="backend SQLite file, export directory or .jsonl file (the study's data)")
    parser.add_argument("--out", help="output directory (default: <study>/fusion)")
    args = parser.parse_args(argv)
    result = evaluate_fusion(args.study, load_samples(args.source).samples, args.out)
    print()
    for name, (m, s) in result["variants"].items():
        print(f"{name:40s} top-1 {m:.3f} ± {s:.3f}")
    app = result["app"]
    print(f"app pair {app['offline_cnn']} + {app['online_bilstm']}: weight_cnn {app['weight_cnn']}, "
          f"test {app['test_accuracy']:.3f} (CNN {app['test_accuracy_cnn']:.3f}, BiLSTM {app['test_accuracy_bilstm']:.3f})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
