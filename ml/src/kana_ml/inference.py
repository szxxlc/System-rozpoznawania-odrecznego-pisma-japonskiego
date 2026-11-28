"""Predictor interface used by the backend.

The backend only depends on `Predictor` and `load_predictor()`. Swapping the mock
for a trained model (task #27) must not require any change in the API.
"""
from __future__ import annotations

import hashlib
import os
import random
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Protocol, runtime_checkable

from .class_set import ClassSet, load_class_set

PREDICTOR_ENV = "KANA_PREDICTOR"


@dataclass(frozen=True)
class Prediction:
    predicted_class_id: int
    predicted_character: str
    score: float | None
    top_k: list[tuple[int, float]]
    model_version: str
    latency_ms: float

    def to_inference(self, created_at: datetime | None = None) -> dict[str, Any]:
        """The 'inference' section of a stored sample (see shared/sample.schema.json)."""
        created_at = created_at or datetime.now(timezone.utc)
        return {
            "model_version": self.model_version,
            "predicted_class_id": self.predicted_class_id,
            "predicted_character": self.predicted_character,
            "score": self.score,
            "top_k": [{"class_id": c, "score": s} for c, s in self.top_k],
            "latency_ms": self.latency_ms,
            "created_at": created_at.isoformat().replace("+00:00", "Z"),
        }


@runtime_checkable
class Predictor(Protocol):
    model_version: str
    class_set: ClassSet

    def predict(self, sample: dict[str, Any]) -> Prediction:
        """Classify one sample in the shared schema format (only 'strokes', 'canvas' and 'task' are read)."""
        ...


class MockPredictor:
    """Stand-in for a real model. NOT a classifier: it never looks at the strokes.

    Returns the expected class with probability `correct_rate`, otherwise a random
    other active class. The choice is seeded by `sample_id`, so predicting the same
    sample twice gives the same result. Scores are made up.
    """

    model_version = "mock"

    def __init__(self, class_set: ClassSet | None = None, correct_rate: float = 0.8, top_k: int = 3):
        if not 0.0 <= correct_rate <= 1.0:
            raise ValueError("correct_rate must be in [0, 1]")
        self.class_set = class_set or load_class_set()
        self.correct_rate = correct_rate
        self.top_k = top_k

    def predict(self, sample: dict[str, Any]) -> Prediction:
        start = time.perf_counter()
        seed = int.from_bytes(hashlib.sha256(sample["sample_id"].encode()).digest()[:8], "big")
        rng = random.Random(seed)

        expected = sample["task"]["expected_class_id"]
        others = [i for i in self.class_set.active_ids if i != expected]
        predicted = expected if rng.random() < self.correct_rate else rng.choice(others)

        score = round(rng.uniform(0.4, 0.95), 3)
        rest = [i for i in self.class_set.active_ids if i != predicted]
        runner_ups = rng.sample(rest, k=min(self.top_k - 1, len(rest)))
        remaining = 1.0 - score
        top_k = [(predicted, score)]
        for i, class_id in enumerate(runner_ups):
            share = round(remaining / (2 ** (i + 1)), 3)
            top_k.append((class_id, share))

        return Prediction(
            predicted_class_id=predicted,
            predicted_character=self.class_set.by_id(predicted).character,
            score=score,
            top_k=top_k,
            model_version=self.model_version,
            latency_ms=round((time.perf_counter() - start) * 1000, 3),
        )


def load_predictor(name: str | None = None) -> Predictor:
    """Create the predictor selected by `name` or the KANA_PREDICTOR environment variable (default: mock)."""
    name = (name or os.environ.get(PREDICTOR_ENV) or "mock").strip().lower()
    if name == "mock":
        return MockPredictor()
    raise ValueError(f"Unknown predictor {name!r}. Available: 'mock' (trained models come in task #27).")
