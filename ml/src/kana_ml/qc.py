"""Data quality report.

    python -m kana_ml.qc <database.sqlite3 | export directory | file.jsonl> [--out DIR] [--n 24]

Prints the dataset summary, rejected and flagged samples, and saves a grid of trajectory plots.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from .quality import dataset_summary, find_suspicious
from .samples import load_samples


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("source", help="backend SQLite file, directory of JSON records or a .jsonl file")
    parser.add_argument("--out", default="qc-report", help="output directory for plots (default: qc-report)")
    parser.add_argument("--n", type=int, default=24, help="number of random samples to plot")
    parser.add_argument("--seed", type=int, default=0)
    args = parser.parse_args(argv)

    result = load_samples(args.source)
    print(result.summary())
    for sample_id, errors in result.rejected:
        print(f"  REJECTED {sample_id}: {'; '.join(errors)}")

    if not result.samples:
        print("No valid samples – nothing to analyse.")
        return 1

    summary = dataset_summary(result.samples)
    summary["missing_classes"] = " ".join(summary["missing_classes"]) or "-"
    print(json.dumps(summary, ensure_ascii=False, indent=2))

    suspicious = find_suspicious(result.samples)
    print(f"{len(suspicious)} flagged samples")
    for sample_id, flags in suspicious:
        print(f"  FLAG {sample_id}: {'; '.join(flags)}")

    from .plotting import save_sample_grid  # optional dependency, imported only when plotting

    out = save_sample_grid(result.samples, Path(args.out) / "samples.png", n=args.n, seed=args.seed,
                           flags=dict(suspicious))
    print(f"Plot saved to {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
