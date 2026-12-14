"""The whole online-vs-offline study in one command: split -> train -> evaluate -> compare.

    python -m kana_ml.pipeline <source> --name km4 --label-source verified_or_expected \\
        --assign WRITER=val WRITER=test ... [--same-person WRITER WRITER] \\
        [--seeds 1 2 3] [--ablations no-dt shuffled-order] [--ablation-seeds 1 2 3] \\
        [--monitor val_accuracy] [--patience 25]

Everything goes to `<out-root>/<timestamp>-<name>/`:
    pipeline.json   the settings of this study
    split.json      the writer-disjoint manifest shared by every model
    runs/           one experiment per model variant and seed, each with evaluation-test/
    comparison/     tables, figures and captions (kana_ml.compare)

The main pair (online BiLSTM and offline CNN) is trained first for every seed, the
online ablations after it, so an interrupted study still has the core comparison.
`--ablation-seeds` trains the ablations on fewer seeds than the main pair (default: the same).
`--resume <study dir>` continues an interrupted study: finished runs are kept, a run
that was cut off is moved aside (`*.failed-N`) and trained again.

Requires the optional `train` extra (TensorFlow / Keras).
"""
from __future__ import annotations

import argparse
import json
import time
from datetime import datetime
from pathlib import Path
from typing import Any

from .training import MONITORS, TrainConfig, now_iso


def _plan(seeds: list[int], ablations: list[str], offline: bool, augment: bool,
          ablation_seeds: list[int] | None = None) -> list[tuple[str, str, int]]:
    """(model, ablation, seed) in training order: the main pair for all seeds first, ablations after."""
    plan = []
    for seed in seeds:
        plan.append(("online_bilstm", "none", seed))
        if offline:
            plan.append(("offline_cnn", "none", seed))
    for ablation in ablations:
        for seed in seeds if ablation_seeds is None else ablation_seeds:
            plan.append(("online_bilstm", ablation, seed))
    return plan


def _run_name(model: str, ablation: str, seed: int, augment: bool) -> str:
    name = {"online_bilstm": "online-bilstm", "offline_cnn": "offline-cnn"}[model]
    if ablation != "none":
        name += f"-{ablation}"
    if not augment:
        name += "-noaug"
    return f"{name}-s{seed}"


def _move_aside(path: Path) -> None:
    n = 1
    while path.with_name(f"{path.name}.failed-{n}").exists():
        n += 1
    path.rename(path.with_name(f"{path.name}.failed-{n}"))
    print(f"moved unfinished run aside: {path.name}.failed-{n}")


def run_study(source: str, study: Path, settings: dict[str, Any]) -> int:
    import keras

    from .compare import compare, load_run
    from .evaluate import evaluate_experiment
    from .samples import load_samples
    from .split import Manifest, make_writer_split
    from .train_offline import train_offline
    from .train_online import ABLATIONS, train_online
    from .training import manifest_meta

    samples = load_samples(source).samples
    split_path = study / "split.json"
    if split_path.exists():
        manifest = Manifest.load(split_path)
        print(f"using the existing split {split_path}")
    else:
        manifest = make_writer_split(samples, label_source=settings["label_source"], assign=settings["assign"],
                                     same_person=settings["same_person"], seed=settings["split_seed"])
        manifest.save(split_path)
    print(json.dumps(manifest.meta["counts"], indent=2))
    for w in manifest.warnings:
        print(f"WARNING (manifest): {w}")

    by_id = {s["sample_id"]: s for s in samples}
    missing = [r.sample_id for r in manifest.rows if r.sample_id not in by_id]
    if missing:
        print(f"{len(missing)} manifest samples are missing in the source, e.g. {missing[:3]}")
        return 1
    train = [by_id[i] for i in manifest.ids("train")]
    val = [by_id[i] for i in manifest.ids("val")]
    labels = manifest.labels()
    meta = manifest_meta(str(split_path), manifest)

    plan = _plan(settings["seeds"], settings["ablations"], settings["offline"], settings["augment"],
                 settings.get("ablation_seeds"))
    runs_dir = study / "runs"
    runs_dir.mkdir(exist_ok=True)
    finished = []
    t_study = time.perf_counter()
    for k, (model, ablation, seed) in enumerate(plan, start=1):
        run = runs_dir / _run_name(model, ablation, seed, settings["augment"])
        print(f"\n=== [{k}/{len(plan)}] {run.name} ===", flush=True)
        if run.exists() and not (run / "summary.json").exists():
            _move_aside(run)
        if not run.exists():
            keras.backend.clear_session()
            config = TrainConfig(augment=settings["augment"], max_epochs=settings["max_epochs"],
                                 patience=settings["patience"], monitor=settings["monitor"], seed=seed)
            if model == "online_bilstm":
                train_online(train, val, labels, run, config, ABLATIONS[ablation],
                             extra_meta={"ablation": ablation, **meta})
            else:
                train_offline(train, val, labels, run, config, extra_meta=meta)
        else:
            print("already trained")
        if not (run / "evaluation-test" / "metrics.json").exists():
            if (run / "evaluation-test").exists():
                _move_aside(run / "evaluation-test")
            result = evaluate_experiment(run, samples, manifest, "test")
            o = result["overall"]
            print(f"test: top-1 {o['accuracy']:.3f}, top-5 {o['top5_accuracy']:.3f}, macro-F1 {o['macro_f1']:.3f}, "
                  f"prediction {result['prediction_time']['median_ms']} ms")
        finished.append(run)
        print(f"elapsed {(time.perf_counter() - t_study) / 60:.1f} min", flush=True)

    out = study / "comparison"
    if out.exists():
        out = study / f"comparison-{datetime.now().strftime('%Y%m%d-%H%M%S')}"
    result = compare([load_run(r) for r in finished], out)
    print()
    for x in result["variants"]:
        print(f"{x['variant']:55s} top-1 {x['accuracy'][0]:.3f} ± {x['accuracy'][1]:.3f}  "
              f"macro-F1 {x['macro_f1'][0]:.3f}  train {x['train_time_s'][0]:.0f} s")
    for m in result["mcnemar"]:
        print(f"McNemar seed {m['seed']}: only online {m['only_online']}, only offline {m['only_offline']}, "
              f"p = {m['p_value']:.3g}")
    print(f"\nstudy finished in {(time.perf_counter() - t_study) / 60:.1f} min: {study}")
    return 0


def main(argv: list[str] | None = None) -> int:
    from .split import LABEL_SOURCES
    from .train_online import ABLATIONS

    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("source", help="backend SQLite file, export directory or .jsonl file")
    parser.add_argument("--name", default="study")
    parser.add_argument("--out-root", default="ml/experiments")
    parser.add_argument("--resume", help="continue an interrupted study directory (its settings are reused)")
    parser.add_argument("--label-source", choices=LABEL_SOURCES, default="verified")
    parser.add_argument("--assign", nargs="+", metavar="WRITER=SPLIT",
                        help="place writers by hand (id or unique prefix); unlisted writers go to train")
    parser.add_argument("--same-person", nargs="+", action="append", metavar="WRITER",
                        help="writer ids (or prefixes) of one person; repeat for more people")
    parser.add_argument("--split-seed", type=int, default=42)
    parser.add_argument("--seeds", type=int, nargs="+", default=[1, 2, 3])
    parser.add_argument("--ablations", nargs="*", choices=[a for a in ABLATIONS if a != "none"],
                        default=["no-dt", "shuffled-order"])
    parser.add_argument("--ablation-seeds", type=int, nargs="+",
                        help="seeds for the ablations (default: the same as --seeds)")
    parser.add_argument("--no-offline", action="store_true", help="train only the online models")
    parser.add_argument("--no-augment", action="store_true")
    parser.add_argument("--max-epochs", type=int, default=TrainConfig.max_epochs)
    parser.add_argument("--patience", type=int, default=25)
    parser.add_argument("--monitor", choices=MONITORS, default="val_accuracy")
    args = parser.parse_args(argv)

    if args.resume:
        study = Path(args.resume)
        settings = json.loads((study / "pipeline.json").read_text(encoding="utf-8"))
        print(f"resuming {study} with its saved settings")
    else:
        assign = None
        if args.assign:
            pairs = [a.split("=", 1) for a in args.assign]
            if any(len(p) != 2 for p in pairs):
                parser.error("--assign expects WRITER=SPLIT pairs")
            assign = dict(pairs)
        settings = {
            "source": str(args.source), "created_at": now_iso(), "label_source": args.label_source,
            "assign": assign, "same_person": args.same_person, "split_seed": args.split_seed,
            "seeds": args.seeds, "ablations": args.ablations,
            "ablation_seeds": args.ablation_seeds, "offline": not args.no_offline,
            "augment": not args.no_augment, "max_epochs": args.max_epochs, "patience": args.patience,
            "monitor": args.monitor,
        }
        study = Path(args.out_root) / f"{datetime.now().strftime('%Y%m%d-%H%M%S')}-{args.name}"
        study.mkdir(parents=True, exist_ok=False)
        (study / "pipeline.json").write_text(json.dumps(settings, ensure_ascii=False, indent=2), encoding="utf-8")
    return run_study(args.source, study, settings)


if __name__ == "__main__":
    raise SystemExit(main())
