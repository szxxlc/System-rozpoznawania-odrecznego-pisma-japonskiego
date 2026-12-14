"""Comparison of evaluated experiments: online trajectory vs offline image (task #30).

    python -m kana_ml.compare <experiment dir> [<experiment dir> ...] --out <dir> [--split test]

Every experiment must already have `evaluation-<split>/` (kana_ml.evaluate) and all of
them must use the same manifest, so every model is scored on exactly the same samples.
Runs that differ only in the seed form one variant (e.g. "BiLSTM (online)" with seeds
1-3); variants are reported as mean and standard deviation over their seeds.

Written to `--out` (never overwritten):
    runs.csv               one row per experiment
    variants.csv           per variant: accuracy, top-5, macro-F1, times, size
    by_device.csv          per variant and input device: accuracy
    pairs.csv              look-alike character pairs: how often a variant confuses them
    mcnemar.csv            paired test online vs offline on the same samples, per seed
    tabela-*.tex           the same tables for the report (LaTeX, booktabs)
    *.png                  figures without titles; captions in PODPISY.md
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import statistics
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any


# Pairs of characters that look alike as images. For some of them the writing order or
# direction differs (e.g. シ/ツ, ソ/ン), which only the online model can see.
LOOKALIKE_PAIRS = [
    ("へ", "ヘ"), ("り", "リ"), ("か", "カ"), ("き", "キ"), ("せ", "セ"), ("や", "ヤ"), ("も", "モ"),
    ("こ", "コ"), ("に", "ニ"), ("ろ", "ロ"), ("シ", "ツ"), ("ソ", "ン"), ("シ", "ン"), ("ソ", "ツ"),
    ("ク", "ケ"), ("ぬ", "め"), ("ね", "れ"), ("れ", "わ"), ("は", "ほ"), ("る", "ろ"), ("あ", "お"),
    ("ウ", "ワ"), ("フ", "ヲ"), ("ア", "マ"), ("さ", "ち"),
]

MODEL_NAMES = {"online_bilstm": "BiLSTM (online)", "offline_cnn": "CNN (offline)"}
ABLATION_NAMES = {"none": "", "no-dt": ", bez czasu (dt)", "shuffled-order": ", losowa kolejność kresek"}
DEVICE_NAMES = {"pen": "rysik", "mouse": "mysz", "touch": "dotyk"}
# Devices with fewer test samples are left out of the device figure (still in the table).
MIN_DEVICE_SAMPLES = 20


@dataclass
class Run:
    path: Path
    variant: tuple[str, str, bool]
    seed: int
    config: dict[str, Any]
    summary: dict[str, Any]
    metrics: dict[str, Any]
    predictions: list[dict[str, str]]
    history: dict[str, list[float]] = field(default_factory=dict)

    @property
    def correct(self) -> dict[str, bool]:
        return {p["sample_id"]: p["correct"] == "1" for p in self.predictions}


def variant_name(variant: tuple[str, str, bool]) -> str:
    model, ablation, augment = variant
    return MODEL_NAMES.get(model, model) + ABLATION_NAMES.get(ablation, f", {ablation}") + (
        "" if augment else ", bez augmentacji")


def load_run(path: str | Path, split: str = "test") -> Run:
    path = Path(path)
    config = json.loads((path / "config.json").read_text(encoding="utf-8"))
    ev = path / f"evaluation-{split}"
    if not (ev / "metrics.json").exists():
        raise FileNotFoundError(f"{path.name} has no evaluation-{split}; run kana_ml.evaluate first")
    with (ev / "predictions.csv").open(encoding="utf-8") as f:
        predictions = list(csv.DictReader(f))
    history_path = path / "history.json"
    return Run(
        path=path,
        variant=(config["model"], config.get("ablation", "none"), config["augmentation"] is not None),
        seed=config["train"]["seed"],
        config=config,
        summary=json.loads((path / "summary.json").read_text(encoding="utf-8")),
        metrics=json.loads((ev / "metrics.json").read_text(encoding="utf-8")),
        predictions=predictions,
        history=json.loads(history_path.read_text(encoding="utf-8")) if history_path.exists() else {},
    )


def _mean_sd(values: list[float]) -> tuple[float, float]:
    return statistics.fmean(values), (statistics.stdev(values) if len(values) > 1 else 0.0)


def mcnemar_exact(b: int, c: int) -> float:
    """Two-sided exact McNemar test (binomial on the discordant pairs b, c)."""
    n = b + c
    if n == 0:
        return 1.0
    k = min(b, c)
    tail = sum(math.comb(n, i) for i in range(k + 1)) / 2 ** n
    return min(1.0, 2 * tail)


def _pair_rate(predictions: list[dict[str, str]], a: str, b: str) -> tuple[int, int]:
    """(confusions between a and b in either direction, test samples of a or b)."""
    support = [p for p in predictions if p["true_class"] in (a, b)]
    wrong = sum(1 for p in support if p["predicted_class"] == (b if p["true_class"] == a else a))
    return wrong, len(support)


def _pct(x: float) -> str:
    return f"{100 * x:.1f}".replace(".", ",")


def _write_csv(path: Path, header: list[str], rows: list[list[Any]]) -> None:
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)


def _write_tex(path: Path, columns: str, header: list[str], rows: list[list[str]]) -> None:
    lines = [f"\\begin{{tabular}}{{{columns}}}", "\\toprule", " & ".join(header) + " \\\\", "\\midrule"]
    lines += [" & ".join(r) + " \\\\" for r in rows]
    lines += ["\\bottomrule", "\\end{tabular}", ""]
    path.write_text("\n".join(lines), encoding="utf-8")


def compare(runs: list[Run], out: str | Path, figures: bool = True) -> dict[str, Any]:
    out = Path(out)
    out.mkdir(parents=True, exist_ok=False)
    fingerprints = {r.metrics.get("dataset_fingerprint") for r in runs}
    sample_sets = {frozenset(p["sample_id"] for p in r.predictions) for r in runs}
    if len(fingerprints) > 1 or len(sample_sets) > 1:
        raise ValueError("experiments were evaluated on different samples; use one manifest for all of them")

    by_variant: dict[tuple[str, str, bool], list[Run]] = defaultdict(list)
    for r in sorted(runs, key=lambda r: (r.variant, r.seed)):
        by_variant[r.variant].append(r)
    order = sorted(by_variant, key=lambda v: (v[0] != "online_bilstm", v[1] != "none", not v[2], v))

    _write_csv(out / "runs.csv",
               ["experiment", "variant", "seed", "accuracy", "top5_accuracy", "macro_f1", "train_time_s",
                "epochs_run", "best_epoch", "prediction_median_ms", "parameters", "model_file_bytes"],
               [[r.path.name, variant_name(r.variant), r.seed, r.metrics["overall"]["accuracy"],
                 r.metrics["overall"]["top5_accuracy"], r.metrics["overall"]["macro_f1"], r.summary["train_time_s"],
                 r.summary["epochs_run"], r.summary["best_epoch"], r.metrics["prediction_time"]["median_ms"],
                 r.metrics["model_size"]["parameters"], r.metrics["model_size"]["file_bytes"]]
                for v in order for r in by_variant[v]])

    # --- variants -------------------------------------------------------------------------
    variants = []
    for v in order:
        rs = by_variant[v]
        acc = _mean_sd([r.metrics["overall"]["accuracy"] for r in rs])
        variants.append({
            "variant": variant_name(v), "key": list(v), "seeds": [r.seed for r in rs],
            "accuracy": acc,
            "top5_accuracy": _mean_sd([r.metrics["overall"]["top5_accuracy"] for r in rs]),
            "macro_f1": _mean_sd([r.metrics["overall"]["macro_f1"] for r in rs]),
            "train_time_s": _mean_sd([r.summary["train_time_s"] for r in rs]),
            "epochs_run": _mean_sd([r.summary["epochs_run"] for r in rs]),
            "prediction_median_ms": _mean_sd([r.metrics["prediction_time"]["median_ms"] for r in rs]),
            "parameters": rs[0].metrics["model_size"]["parameters"],
            "model_file_kb": rs[0].metrics["model_size"]["file_bytes"] / 1024,
        })
    _write_csv(out / "variants.csv",
               ["variant", "seeds", "accuracy_mean", "accuracy_sd", "top5_mean", "macro_f1_mean", "macro_f1_sd",
                "train_time_s_mean", "epochs_mean", "prediction_ms_mean", "parameters", "model_file_kb"],
               [[x["variant"], len(x["seeds"]), x["accuracy"][0], x["accuracy"][1], x["top5_accuracy"][0],
                 x["macro_f1"][0], x["macro_f1"][1], x["train_time_s"][0], x["epochs_run"][0],
                 x["prediction_median_ms"][0], x["parameters"], round(x["model_file_kb"], 1)] for x in variants])
    _write_tex(out / "tabela-porownanie.tex", "lrrrrrr",
               ["Wariant", "Top-1 [\\%]", "Top-5 [\\%]", "Macro-F1", "Trening [s]", "Predykcja [ms]", "Parametry"],
               [[x["variant"],
                 f"{_pct(x['accuracy'][0])} $\\pm$ {_pct(x['accuracy'][1])}",
                 _pct(x["top5_accuracy"][0]),
                 f"{x['macro_f1'][0]:.3f}".replace(".", ","),
                 f"{x['train_time_s'][0]:.0f}",
                 f"{x['prediction_median_ms'][0]:.1f}".replace(".", ","),
                 f"{x['parameters']:,}".replace(",", "\\,")] for x in variants])

    # --- per device -----------------------------------------------------------------------
    devices = sorted({d for r in runs for d in r.metrics["by_group"].get("pointer_type", {})})
    device_rows = []
    for v in order:
        row = [variant_name(v)]
        for d in devices:
            accs = [r.metrics["by_group"]["pointer_type"][d]["accuracy"] for r in by_variant[v]
                    if d in r.metrics["by_group"].get("pointer_type", {})]
            row.append(statistics.fmean(accs) if accs else None)
        device_rows.append(row)
    n_by_device = {d: next(r.metrics["by_group"]["pointer_type"][d]["n"] for r in runs
                           if d in r.metrics["by_group"].get("pointer_type", {})) for d in devices}
    _write_csv(out / "by_device.csv", ["variant", *[f"{d} (n={n_by_device[d]})" for d in devices]], device_rows)
    _write_tex(out / "tabela-urzadzenia.tex", "l" + "r" * len(devices),
               ["Wariant", *[f"{DEVICE_NAMES.get(d, d)} ($n={n_by_device[d]}$)" for d in devices]],
               [[row[0], *[_pct(x) if x is not None else "--" for x in row[1:]]] for row in device_rows])

    # --- look-alike pairs (main online vs main offline) -----------------------------------
    # the main pair: both models without ablation, with augmentation if such runs exist
    augment = any(v[2] for v in by_variant if v[1] == "none")
    main_online, main_offline = ("online_bilstm", "none", augment), ("offline_cnn", "none", augment)
    pair_variants = [v for v in (main_online, main_offline) if v in by_variant]
    pair_rows = []
    for a, b in LOOKALIKE_PAIRS:
        rates = []
        for v in pair_variants:
            wrong = sum(_pair_rate(r.predictions, a, b)[0] for r in by_variant[v])
            total = sum(_pair_rate(r.predictions, a, b)[1] for r in by_variant[v])
            rates.append((wrong, total))
        if rates and rates[0][1]:
            pair_rows.append([f"{a}/{b}", rates[0][1] // len(by_variant[pair_variants[0]]),
                              *[w / t if t else 0.0 for w, t in rates]])
    _write_csv(out / "pairs.csv", ["pair", "test_samples", *[variant_name(v) for v in pair_variants]], pair_rows)
    _write_tex(out / "tabela-pary.tex", "lr" + "r" * len(pair_variants),
               ["Para", "$n$", *[f"{variant_name(v)} [\\%]" for v in pair_variants]],
               [[r[0], str(r[1]), *[_pct(x) for x in r[2:]]] for r in pair_rows])

    # --- McNemar online vs offline, seed by seed ------------------------------------------
    mcnemar = []
    if len(pair_variants) == 2:
        offline_by_seed = {r.seed: r for r in by_variant[main_offline]}
        for on in by_variant[main_online]:
            off = offline_by_seed.get(on.seed)
            if off is None:
                continue
            a, b = on.correct, off.correct
            only_online = sum(1 for k in a if a[k] and not b[k])
            only_offline = sum(1 for k in a if b[k] and not a[k])
            mcnemar.append({"seed": on.seed, "n": len(a), "both_correct": sum(1 for k in a if a[k] and b[k]),
                            "only_online": only_online, "only_offline": only_offline,
                            "both_wrong": sum(1 for k in a if not a[k] and not b[k]),
                            "p_value": mcnemar_exact(only_online, only_offline)})
    _write_csv(out / "mcnemar.csv", ["seed", "n", "both_correct", "only_online", "only_offline", "both_wrong",
                                     "p_value"], [list(m.values()) for m in mcnemar])
    if mcnemar:
        _write_tex(out / "tabela-mcnemar.tex", "rrrrrr",
                   ["Seed", "Oba dobrze", "Tylko online", "Tylko offline", "Oba źle", "$p$"],
                   [[str(m["seed"]), str(m["both_correct"]), str(m["only_online"]), str(m["only_offline"]),
                     str(m["both_wrong"]), f"{m['p_value']:.3g}".replace(".", ",")] for m in mcnemar])

    result = {"runs": [r.path.name for r in runs], "variants": variants, "devices": devices,
              "mcnemar": mcnemar, "dataset_fingerprint": fingerprints.pop()}
    (out / "comparison.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")

    if figures:
        try:
            from kana_ml import plotting
        except ImportError:
            return result
        plotting.plot_variant_accuracy(
            [x["variant"] for x in variants],
            [[r.metrics["overall"]["accuracy"] for r in by_variant[v]] for v in order],
            out / "dokladnosc-warianty.png")
        if pair_variants:
            shown = [i for i, d in enumerate(devices) if n_by_device[d] >= MIN_DEVICE_SAMPLES]
            if shown:
                plotting.plot_device_accuracy(
                    [f"{DEVICE_NAMES.get(devices[i], devices[i])} (n={n_by_device[devices[i]]})" for i in shown],
                    {variant_name(v): [device_rows[order.index(v)][1 + i] for i in shown] for v in pair_variants},
                    out / "dokladnosc-urzadzenia.png")
            curves = {variant_name(v): by_variant[v][0] for v in pair_variants if by_variant[v][0].history}
            if curves:
                plotting.plot_learning_curves({k: r.history for k, r in curves.items()},
                                              {k: r.summary["best_epoch"] for k, r in curves.items()},
                                              out / "krzywe-uczenia-online-offline.png")
        _write_captions(out, devices, n_by_device, by_variant, pair_variants)
    return result


def _omitted_devices(devices: list[str], n_by_device: dict[str, int]) -> str:
    small = [d for d in devices if n_by_device[d] < MIN_DEVICE_SAMPLES]
    if not small:
        return ""
    names = ", ".join(f"{DEVICE_NAMES.get(d, d)} ({n_by_device[d]})" for d in small)
    return f" Pominięto urządzenia z mniej niż {MIN_DEVICE_SAMPLES} próbkami testowymi: {names}."


def _write_captions(out: Path, devices: list[str], n_by_device: dict[str, int],
                    by_variant: dict[tuple[str, str, bool], list[Run]], pair_variants: list) -> None:
    seeds = sorted({r.seed for rs in by_variant.values() for r in rs})
    n = next(iter(by_variant.values()))[0].metrics["overall"]["n"]
    blocks = [
        ("dokladnosc-warianty.png", "fig:dokladnosc-warianty",
         f"Dokładność top-1 na zbiorze testowym ({n} próbek autorów nieobecnych w treningu) dla każdego wariantu. "
         f"Punkty: pojedyncze treningi z różnymi ziarnami losowania ({len(seeds)}), kreska: średnia."),
        ("dokladnosc-urzadzenia.png", "fig:dokladnosc-urzadzenia",
         "Dokładność top-1 modelu online (BiLSTM) i offline (CNN) według urządzenia wejściowego, średnia z ziaren "
         "losowania; $n$ to liczba próbek testowych." + _omitted_devices(devices, n_by_device)),
        ("krzywe-uczenia-online-offline.png", "fig:krzywe-online-offline",
         "Dokładność top-1 w kolejnych epokach treningu modelu online i offline: (a) zbiór treningowy, "
         "(b) zbiór walidacyjny. Kropka oznacza epokę, której wagi zachowano."),
    ]
    text = ["# Podpisy rysunków (rysunki nie mają tytułów)", ""]
    for file, label, caption in blocks:
        if not (out / file).exists():
            continue
        text += [f"## {file}", "", "```latex", "\\begin{figure}[htbp]", "  \\centering",
                 f"  \\includegraphics[width=\\linewidth]{{{file}}}", f"  \\caption{{{caption}}}",
                 f"  \\label{{{label}}}", "\\end{figure}", "```", ""]
    (out / "PODPISY.md").write_text("\n".join(text), encoding="utf-8")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("experiments", nargs="+", help="evaluated experiment directories")
    parser.add_argument("--out", required=True, help="new directory for the comparison")
    parser.add_argument("--split", default="test", choices=("val", "test"))
    parser.add_argument("--no-figures", action="store_true")
    args = parser.parse_args(argv)
    result = compare([load_run(p, args.split) for p in args.experiments], args.out, figures=not args.no_figures)
    for x in result["variants"]:
        print(f"{x['variant']:55s} top-1 {x['accuracy'][0]:.3f} ± {x['accuracy'][1]:.3f}  "
              f"macro-F1 {x['macro_f1'][0]:.3f}  train {x['train_time_s'][0]:.0f} s  "
              f"predict {x['prediction_median_ms'][0]:.1f} ms  ({len(x['seeds'])} seeds)")
    for m in result["mcnemar"]:
        print(f"McNemar seed {m['seed']}: only online {m['only_online']}, only offline {m['only_offline']}, "
              f"p = {m['p_value']:.3g}")
    print(f"saved {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
