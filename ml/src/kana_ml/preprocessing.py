"""Online preprocessing: raw stroke trajectory -> fixed-size feature sequence for sequence models.

Every step is controlled by `OnlineConfig`, so experiments can switch features off
(e.g. timing or stroke order) to measure how much they contribute. The config and
its version are stored with each experiment; the same config must be used for
training and inference.

Coordinates in the stored samples stay raw; normalization happens only here.
"""
from __future__ import annotations

import hashlib
import json
import random
from dataclasses import asdict, dataclass, field
from typing import Any

import numpy as np

from kana_ml.cleaning import DEFAULT_MIN_STROKE_LENGTH, drop_short_strokes

PREPROCESSING_VERSION = "online-v1"

# Available per-point features (order in the output follows `OnlineConfig.features`):
#   x, y         normalized position (bounding box centred, larger side scaled to 1)
#   dx, dy       displacement from the previous point; at a stroke start it is the pen-up jump
#   dt           time since the previous point in seconds (clipped at `max_dt_s`)
#   pen_start    1.0 at the first point of a stroke
#   pen_end      1.0 at the last point of a stroke
FEATURES = ("x", "y", "dx", "dy", "dt", "pen_start", "pen_end")


@dataclass(frozen=True)
class OnlineConfig:
    features: tuple[str, ...] = FEATURES
    resample_step: float | None = 0.02    # arc-length step as a fraction of the normalized size; None = raw points
    max_len: int = 256                    # longer sequences are subsampled uniformly, shorter are padded
    max_dt_s: float = 1.0
    stroke_order: str = "original"        # "original" | "shuffled" (ablation: hides stroke order)
    stroke_direction: str = "original"    # "original" | "random" (ablation: hides drawing direction)
    min_stroke_length: float | None = DEFAULT_MIN_STROKE_LENGTH  # drop pen bounces (fraction of canvas side); None = keep all
    version: str = field(default=PREPROCESSING_VERSION)

    def __post_init__(self) -> None:
        unknown = set(self.features) - set(FEATURES)
        if unknown or not self.features:
            raise ValueError(f"Unknown or empty features: {sorted(unknown)}; available: {FEATURES}")
        if self.stroke_order not in ("original", "shuffled"):
            raise ValueError("stroke_order must be 'original' or 'shuffled'")
        if self.stroke_direction not in ("original", "random"):
            raise ValueError("stroke_direction must be 'original' or 'random'")
        if self.resample_step is not None and self.resample_step <= 0:
            raise ValueError("resample_step must be positive or None")
        if self.max_len < 2:
            raise ValueError("max_len must be at least 2")
        if self.min_stroke_length is not None and self.min_stroke_length < 0:
            raise ValueError("min_stroke_length must be non-negative or None")

    def to_dict(self) -> dict[str, Any]:
        d = asdict(self)
        d["features"] = list(self.features)
        return d

    @property
    def fingerprint(self) -> str:
        """Short hash identifying this exact configuration (for experiment records)."""
        raw = json.dumps(self.to_dict(), sort_keys=True).encode()
        return f"{self.version}-{hashlib.sha256(raw).hexdigest()[:8]}"


def _strokes_as_arrays(sample: dict[str, Any]) -> list[np.ndarray]:
    """Each stroke as an array of shape (n, 3): x, y, t (raw)."""
    return [np.array([[p["x"], p["y"], p["t"]] for p in s["points"]], dtype=np.float64) for s in sample["strokes"]]


def _normalize(strokes: list[np.ndarray]) -> list[np.ndarray]:
    allpts = np.concatenate(strokes)[:, :2]
    lo, hi = allpts.min(axis=0), allpts.max(axis=0)
    center = (lo + hi) / 2
    scale = max(float((hi - lo).max()), 1e-6)  # a single dot must not divide by zero
    out = []
    for s in strokes:
        s = s.copy()
        s[:, :2] = (s[:, :2] - center) / scale
        out.append(s)
    return out


def _resample_stroke(stroke: np.ndarray, step: float) -> np.ndarray:
    """Points at equal arc-length spacing within one stroke; time is interpolated too.
    Strokes are never joined, so no fake line is drawn between them."""
    if len(stroke) < 2:
        return stroke
    seg = np.linalg.norm(np.diff(stroke[:, :2], axis=0), axis=1)
    dist = np.concatenate([[0.0], np.cumsum(seg)])
    total = dist[-1]
    if total < step:
        return stroke[[0, -1]] if total > 0 else stroke[:1]
    targets = np.append(np.arange(0.0, total, step), total)
    return np.stack([np.interp(targets, dist, stroke[:, k]) for k in range(3)], axis=1)


def _apply_ablations(strokes: list[np.ndarray], config: OnlineConfig, seed: str) -> list[np.ndarray]:
    if config.stroke_order == "original" and config.stroke_direction == "original":
        return strokes
    rng = random.Random(seed)
    strokes = list(strokes)
    if config.stroke_direction == "random":
        strokes = [s[::-1] if rng.random() < 0.5 else s for s in strokes]
    if config.stroke_order == "shuffled":
        rng.shuffle(strokes)
    # Rebuild a monotonic time axis so dt keeps meaning only "speed inside a stroke".
    rebuilt, offset = [], 0.0
    for s in strokes:
        s = s.copy()
        t = np.abs(s[:, 2] - s[0, 2])
        s[:, 2] = offset + t
        offset = s[-1, 2] + 1.0
        rebuilt.append(s)
    return rebuilt


def sample_to_sequence(sample: dict[str, Any], config: OnlineConfig = OnlineConfig()) -> np.ndarray:
    """Feature sequence of shape (n_points, n_features), before padding."""
    strokes = _normalize(_strokes_as_arrays(drop_short_strokes(sample, config.min_stroke_length)))
    if config.resample_step is not None:
        strokes = [_resample_stroke(s, config.resample_step) for s in strokes]
    strokes = _apply_ablations(strokes, config, seed=sample["sample_id"])

    rows = []
    prev = None
    for stroke in strokes:
        for i, (x, y, t) in enumerate(stroke):
            dx = dy = dt = 0.0
            if prev is not None:
                dx, dy, dt = x - prev[0], y - prev[1], (t - prev[2]) / 1000.0
            rows.append({
                "x": x, "y": y, "dx": dx, "dy": dy,
                "dt": float(np.clip(dt, 0.0, config.max_dt_s)),
                "pen_start": 1.0 if i == 0 else 0.0,
                "pen_end": 1.0 if i == len(stroke) - 1 else 0.0,
            })
            prev = (x, y, t)
    return np.array([[r[f] for f in config.features] for r in rows], dtype=np.float32)


def _fit_length(seq: np.ndarray, max_len: int) -> np.ndarray:
    if len(seq) <= max_len:
        return seq
    # uniform subsampling keeps the first and last point; stroke flags may be lost on dropped points
    idx = np.round(np.linspace(0, len(seq) - 1, max_len)).astype(int)
    return seq[idx]


def build_online_dataset(samples: list[dict[str, Any]], config: OnlineConfig = OnlineConfig()
                         ) -> tuple[np.ndarray, np.ndarray]:
    """Padded batch for sequence models.

    Returns X of shape (N, max_len, n_features) and a boolean mask (N, max_len) that is
    True for real points. Padding positions are zeros but are identified only by the
    mask, so genuine zero values (e.g. dx = 0) are never mistaken for padding.
    """
    X = np.zeros((len(samples), config.max_len, len(config.features)), dtype=np.float32)
    mask = np.zeros((len(samples), config.max_len), dtype=bool)
    for i, sample in enumerate(samples):
        seq = _fit_length(sample_to_sequence(sample, config), config.max_len)
        X[i, : len(seq)] = seq
        mask[i, : len(seq)] = True
    return X, mask
