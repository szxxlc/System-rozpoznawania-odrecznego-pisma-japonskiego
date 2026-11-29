"""Dataset statistics and heuristics that flag samples worth a manual look.

Flags are hints for the reviewer, not automatic rejections: a valid but unusual
sample (e.g. a very slow writer) must not disappear from the data silently.
"""
from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass
from statistics import median
from typing import Any

from .class_set import ClassSet, load_class_set

Record = dict[str, Any]

# Thresholds for flags. Basic kana have at most 4 strokes; generous limits avoid noise.
MIN_POINTS = 5
MIN_EXTENT_FRACTION = 0.05     # drawing smaller than 5% of the canvas side
MAX_STROKES = 8
MAX_DURATION_MS = 30_000
MAX_MEDIAN_DT_MS = 50          # fewer than ~20 events per second while drawing


@dataclass(frozen=True)
class SampleStats:
    n_strokes: int
    n_points: int
    duration_ms: float
    extent_fraction: float     # larger side of the bounding box / larger canvas side
    median_dt_ms: float | None


def sample_stats(sample: Record) -> SampleStats:
    points = [p for s in sample["strokes"] for p in s["points"]]
    xs, ys, ts = [p["x"] for p in points], [p["y"] for p in points], [p["t"] for p in points]
    canvas = sample["canvas"]
    extent = max(max(xs) - min(xs), max(ys) - min(ys))
    dts = [b["t"] - a["t"] for s in sample["strokes"] for a, b in zip(s["points"], s["points"][1:])]
    return SampleStats(
        n_strokes=len(sample["strokes"]),
        n_points=len(points),
        duration_ms=max(ts) - min(ts),
        extent_fraction=extent / max(canvas["width_css_px"], canvas["height_css_px"]),
        median_dt_ms=median(dts) if dts else None,
    )


def flag_sample(sample: Record) -> list[str]:
    st = sample_stats(sample)
    flags = []
    if st.n_points < MIN_POINTS:
        flags.append(f"only {st.n_points} points")
    if st.extent_fraction < MIN_EXTENT_FRACTION:
        flags.append(f"very small drawing ({st.extent_fraction:.0%} of canvas)")
    if st.n_strokes > MAX_STROKES:
        flags.append(f"{st.n_strokes} strokes")
    if st.duration_ms > MAX_DURATION_MS:
        flags.append(f"took {st.duration_ms / 1000:.0f} s")
    if st.median_dt_ms is not None and st.median_dt_ms > MAX_MEDIAN_DT_MS:
        flags.append(f"sparse sampling (median {st.median_dt_ms:.0f} ms between points)")
    return flags


def find_suspicious(samples: list[Record]) -> list[tuple[str, list[str]]]:
    return [(s["sample_id"], f) for s in samples if (f := flag_sample(s))]


def dataset_summary(samples: list[Record], class_set: ClassSet | None = None) -> dict[str, Any]:
    """Counts needed to judge whether a dataset supports a writer-disjoint split."""
    class_set = class_set or load_class_set()
    per_class = Counter(s["task"]["expected_class_id"] for s in samples)
    per_writer = Counter(s["writer_id"] for s in samples)
    writers_per_class: dict[int, set[str]] = defaultdict(set)
    for s in samples:
        writers_per_class[s["task"]["expected_class_id"]].add(s["writer_id"])
    review = Counter((s.get("review") or {}).get("status", "unreviewed") for s in samples)
    return {
        "samples": len(samples),
        "writers": len(per_writer),
        "classes_present": len(per_class),
        "classes_total": len(class_set),
        "missing_classes": [c.character for c in class_set.classes if c.id not in per_class],
        "samples_per_class": {"min": min(per_class.values(), default=0), "max": max(per_class.values(), default=0)},
        "writers_per_class_min": min((len(w) for w in writers_per_class.values()), default=0),
        "samples_per_writer": dict(per_writer.most_common()),
        "pointer_types": dict(Counter(s["device"]["pointer_type"] for s in samples)),
        "modes": dict(Counter(s["task"]["mode"] for s in samples)),
        "review_status": dict(review),
    }
