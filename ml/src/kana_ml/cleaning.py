"""Removal of accidental micro-strokes before any preprocessing.

Some pens register a few near-zero-length strokes when they touch the screen (the pen
"bounces" at the start point). They carry no shape, but they still add pen-up/pen-down
events to the online sequence and dots to the rendered image. Stored samples are never
changed; the filter runs on a copy, inside the online and offline preprocessing, with
the threshold recorded in their configs.

The threshold is a fraction of the larger canvas side, so it means the same on canvases
of different sizes. In the first data (canvas 280-360 px) real strokes were never shorter
than 20 px, while pen bounces were below 10 px.
"""
from __future__ import annotations

import math
from typing import Any

DEFAULT_MIN_STROKE_LENGTH = 0.03   # fraction of the larger canvas side (~11 px on a 360 px canvas)


def stroke_length(stroke: dict[str, Any]) -> float:
    """Arc length of one stroke in raw canvas pixels; a single point has length 0."""
    pts = stroke["points"]
    return sum(math.dist((a["x"], a["y"]), (b["x"], b["y"])) for a, b in zip(pts, pts[1:]))


def drop_short_strokes(sample: dict[str, Any], min_length: float | None = DEFAULT_MIN_STROKE_LENGTH
                       ) -> dict[str, Any]:
    """Copy of `sample` without strokes shorter than `min_length` x the larger canvas side.

    `None` or 0 disables the filter. If every stroke would be dropped, the longest one is
    kept, so the result is never empty. The input sample is not modified (the copy is
    shallow: kept strokes are shared with the input).
    """
    if not min_length:
        return sample
    canvas = sample.get("canvas") or {}
    side = max(canvas.get("width_css_px") or 0, canvas.get("height_css_px") or 0)
    if side <= 0:
        return sample
    threshold = min_length * side
    lengths = [stroke_length(s) for s in sample["strokes"]]
    kept = [s for s, length in zip(sample["strokes"], lengths) if length >= threshold]
    if len(kept) == len(sample["strokes"]):
        return sample
    if not kept:
        kept = [sample["strokes"][lengths.index(max(lengths))]]
    return {**sample, "strokes": kept}
