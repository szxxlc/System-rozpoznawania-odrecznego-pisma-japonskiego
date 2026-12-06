"""Training-time augmentation of raw trajectories.

Small random geometric and timing distortions so a model trained mostly on one
writer sees more variety. Used only for training samples, never for validation or
test. Works on the raw sample (before preprocessing), keeps stroke boundaries and
point order, and uses Python's `random` with an explicit seed so runs repeat.
"""
from __future__ import annotations

import copy
import math
import random
from dataclasses import asdict, dataclass
from typing import Any


@dataclass(frozen=True)
class AugmentConfig:
    rotation_deg: float = 10.0      # uniform in [-r, r]
    scale: float = 0.10             # per-axis factor in [1 - s, 1 + s]
    shear: float = 0.15             # horizontal shear factor in [-s, s]
    jitter: float = 0.01            # per-point noise, std as a fraction of the character size
    tempo: float = 0.20             # time stretched by a factor in [1 - t, 1 + t]

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def augment_sample(sample: dict[str, Any], rng: random.Random, config: AugmentConfig = AugmentConfig()
                   ) -> dict[str, Any]:
    """Return a distorted copy of `sample`; the original is not modified."""
    out = copy.deepcopy(sample)
    points = [p for s in out["strokes"] for p in s["points"]]
    xs, ys = [p["x"] for p in points], [p["y"] for p in points]
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    size = max(max(xs) - min(xs), max(ys) - min(ys), 1e-6)

    angle = math.radians(rng.uniform(-config.rotation_deg, config.rotation_deg))
    sx = 1 + rng.uniform(-config.scale, config.scale)
    sy = 1 + rng.uniform(-config.scale, config.scale)
    shear = rng.uniform(-config.shear, config.shear)
    tempo = 1 + rng.uniform(-config.tempo, config.tempo)
    cos_a, sin_a = math.cos(angle), math.sin(angle)

    for p in points:
        x, y = p["x"] - cx, p["y"] - cy
        x, y = x * sx + shear * y, y * sy
        x, y = x * cos_a - y * sin_a, x * sin_a + y * cos_a
        p["x"] = cx + x + rng.gauss(0.0, config.jitter * size)
        p["y"] = cy + y + rng.gauss(0.0, config.jitter * size)
        p["t"] = p["t"] * tempo
    return out
