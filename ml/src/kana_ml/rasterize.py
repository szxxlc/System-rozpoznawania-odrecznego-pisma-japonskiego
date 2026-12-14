"""Offline rasterization: the same trajectory rendered as a static image for image models.

The image carries only the final shape: no time, no stroke order, no direction and no
pressure (constant line width), so an online-vs-offline comparison isolates exactly
the information that the trajectory adds. Rendering is analytic (distance of each
pixel centre to the nearest segment), which gives deterministic anti-aliasing without
extra dependencies.
"""
from __future__ import annotations

import hashlib
import json
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

import numpy as np

from kana_ml.cleaning import DEFAULT_MIN_STROKE_LENGTH, drop_short_strokes

RASTER_VERSION = "offline-v1"


@dataclass(frozen=True)
class OfflineConfig:
    size: int = 64            # output image is size x size
    line_width: float = 2.0   # in output pixels, constant for every sample and device
    margin: float = 4.0       # empty border in output pixels; the character fills the rest
    min_stroke_length: float | None = DEFAULT_MIN_STROKE_LENGTH  # drop pen bounces (fraction of canvas side)
    version: str = field(default=RASTER_VERSION)

    def __post_init__(self) -> None:
        if self.size < 8:
            raise ValueError("size must be at least 8")
        if self.line_width <= 0:
            raise ValueError("line_width must be positive")
        if not 0 <= self.margin < self.size / 2 - 1:
            raise ValueError("margin must leave room for the character")
        if self.min_stroke_length is not None and self.min_stroke_length < 0:
            raise ValueError("min_stroke_length must be non-negative or None")

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @property
    def fingerprint(self) -> str:
        raw = json.dumps(self.to_dict(), sort_keys=True).encode()
        return f"{self.version}-{hashlib.sha256(raw).hexdigest()[:8]}"


def _fit_to_image(sample: dict[str, Any], config: OfflineConfig) -> list[np.ndarray]:
    """Stroke points in output pixel coordinates: centred, larger side scaled to size - 2*margin."""
    strokes = [np.array([[p["x"], p["y"]] for p in s["points"]], dtype=np.float64) for s in sample["strokes"]]
    allpts = np.concatenate(strokes)
    lo, hi = allpts.min(axis=0), allpts.max(axis=0)
    extent = float((hi - lo).max())
    scale = (config.size - 2 * config.margin) / extent if extent > 0 else 1.0
    center_in, center_out = (lo + hi) / 2, np.array([config.size / 2, config.size / 2])
    return [(s - center_in) * scale + center_out for s in strokes]


def _segments(strokes: list[np.ndarray]) -> tuple[np.ndarray, np.ndarray]:
    """Start and end points of all segments; a single-point stroke becomes a zero-length segment (a dot).
    Segments never connect different strokes."""
    starts, ends = [], []
    for s in strokes:
        if len(s) == 1:
            starts.append(s)
            ends.append(s)
        else:
            starts.append(s[:-1])
            ends.append(s[1:])
    return np.concatenate(starts), np.concatenate(ends)


def _split_long_segments(a: np.ndarray, b: np.ndarray, max_len: float = 1.0) -> tuple[np.ndarray, np.ndarray]:
    """Cut segments into collinear pieces of at most `max_len` pixels (the drawn shape does not change)."""
    pieces = np.maximum(np.ceil(np.linalg.norm(b - a, axis=1) / max_len).astype(int), 1)
    idx = np.repeat(np.arange(len(a)), pieces)
    k = np.arange(len(idx)) - np.repeat(np.cumsum(pieces) - pieces, pieces)
    f0, f1 = (k / pieces[idx])[:, None], ((k + 1) / pieces[idx])[:, None]
    d = b[idx] - a[idx]
    return a[idx] + f0 * d, a[idx] + f1 * d


def rasterize(sample: dict[str, Any], config: OfflineConfig = OfflineConfig()) -> np.ndarray:
    """Grayscale image (size, size), float32 in [0, 1]: white character (1) on black background (0)."""
    a, b = _segments(_fit_to_image(drop_short_strokes(sample, config.min_stroke_length), config))
    n = config.size
    # Only pixels closer than `reach` to a segment get any ink. After cutting segments to <= 1 px,
    # those pixels lie in a small window around each piece's start, so distances are computed
    # exactly but only there (instead of every pixel against every segment).
    reach = config.line_width / 2 + 0.5
    a, b = _split_long_segments(a, b)
    half = int(np.ceil(reach + 1.0))
    offsets = np.arange(-half, half + 1)
    ox, oy = np.meshgrid(offsets, offsets)
    base = np.floor(a).astype(int)                                          # (S, 2)
    px = base[:, 0:1] + ox.ravel()[None, :]                                 # (S, W)
    py = base[:, 1:2] + oy.ravel()[None, :]
    inside = (px >= 0) & (px < n) & (py >= 0) & (py < n)
    cx, cy = px + 0.5, py + 0.5                                             # pixel centres
    ab = b - a
    ab_len2 = np.einsum("ij,ij->i", ab, ab)[:, None]
    t = ((cx - a[:, 0:1]) * ab[:, 0:1] + (cy - a[:, 1:2]) * ab[:, 1:2]) / np.maximum(ab_len2, 1e-12)
    t = np.where(ab_len2 > 0, np.clip(t, 0.0, 1.0), 0.0)
    d = np.hypot(cx - (a[:, 0:1] + t * ab[:, 0:1]), cy - (a[:, 1:2] + t * ab[:, 1:2]))

    dist = np.full(n * n, np.inf)
    np.minimum.at(dist, (py * n + px)[inside], d[inside])

    # full intensity inside the line, linear 1-pixel falloff at the edge (anti-aliasing)
    img = np.clip(config.line_width / 2 + 0.5 - dist, 0.0, 1.0)
    return img.reshape(n, n).astype(np.float32)


def build_offline_dataset(samples: list[dict[str, Any]], config: OfflineConfig = OfflineConfig()) -> np.ndarray:
    """Batch of shape (N, size, size, 1) for image models (channels-last, as Keras expects)."""
    out = np.zeros((len(samples), config.size, config.size, 1), dtype=np.float32)
    for i, sample in enumerate(samples):
        out[i, :, :, 0] = rasterize(sample, config)
    return out


def save_png(image: np.ndarray, path: str | Path) -> Path:
    """Save one rasterized image for preview or reports (requires the optional `qc` extra)."""
    import matplotlib.image

    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    matplotlib.image.imsave(path, np.squeeze(image), cmap="gray", vmin=0.0, vmax=1.0)
    return path
