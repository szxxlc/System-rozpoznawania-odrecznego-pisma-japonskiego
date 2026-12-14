"""Predictor interface used by the backend.

The backend only depends on `Predictor` and `load_predictor()`. The mock and the
trained models (`offline_cnn`, `online_bilstm`: NumPy model files from
`kana_ml.model_bundle`) are interchangeable without any change in the API. Several
trained models can run side by side (`MultiPredictor`): the first one is the main
model, the others are stored next to it in `inference.other_models`.
"""
from __future__ import annotations

import hashlib
import os
import random
import time
from dataclasses import dataclass, replace
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Protocol, runtime_checkable

import numpy as np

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
    others: tuple[Prediction, ...] = ()   # further models on the same sample (MultiPredictor)

    def _result(self) -> dict[str, Any]:
        return {
            "model_version": self.model_version,
            "predicted_class_id": self.predicted_class_id,
            "predicted_character": self.predicted_character,
            "score": self.score,
            "top_k": [{"class_id": c, "score": s} for c, s in self.top_k],
            "latency_ms": self.latency_ms,
        }

    def to_inference(self, created_at: datetime | None = None) -> dict[str, Any]:
        """The 'inference' section of a stored sample (see shared/sample.schema.json)."""
        created_at = created_at or datetime.now(timezone.utc)
        inference = self._result()
        if self.others:
            inference["other_models"] = [other._result() for other in self.others]
        inference["created_at"] = created_at.isoformat().replace("+00:00", "Z")
        return inference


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


class BundlePredictor:
    """A trained model (online BiLSTM or offline CNN) run with NumPy from a file of `kana_ml.model_bundle`.

    Uses exactly the preprocessing the model was trained with (checked by its fingerprint)
    and refuses a model trained on a different class list than `shared/classes.json`."""

    def __init__(self, model_path: str | Path, class_set: ClassSet | None = None, top_k: int = 3):
        from .model_bundle import load_bundle

        self.class_set = class_set or load_class_set()
        self.model = load_bundle(model_path)
        meta = self.model.meta
        characters = [c.character for c in self.class_set.classes]
        if meta["class_set_version"] != self.class_set.version or meta["characters"] != characters:
            raise ValueError(f"model classes ({meta['class_set_version']}) do not match "
                             f"shared/classes.json ({self.class_set.version})")
        self.kind = meta["model"]
        pre = {k: v for k, v in meta["preprocessing"].items() if k != "fingerprint"}
        if self.kind == "online_bilstm":
            from .preprocessing import OnlineConfig

            pre["features"] = tuple(pre["features"])
            self.preprocessing: Any = OnlineConfig(**pre)
        else:
            from .rasterize import OfflineConfig

            self.preprocessing = OfflineConfig(**pre)
        if self.preprocessing.fingerprint != meta["preprocessing"]["fingerprint"]:
            raise ValueError("preprocessing settings of the model do not reproduce their fingerprint")
        self.model_version = meta["model_version"]
        self.top_k = top_k

    def _model_input(self, sample: dict[str, Any]) -> np.ndarray:
        if self.kind == "online_bilstm":
            from .preprocessing import _fit_length, sample_to_sequence

            return _fit_length(sample_to_sequence(sample, self.preprocessing), self.preprocessing.max_len)
        from .rasterize import rasterize

        return rasterize(sample, self.preprocessing)

    def predict(self, sample: dict[str, Any]) -> Prediction:
        start = time.perf_counter()
        probs = self.model.predict_proba(self._model_input(sample))
        active = set(self.class_set.active_ids)
        ranked = [int(i) for i in np.argsort(-probs, kind="stable") if int(i) in active][: self.top_k]
        best = ranked[0]
        return Prediction(
            predicted_class_id=best,
            predicted_character=self.class_set.by_id(best).character,
            score=round(float(probs[best]), 4),
            top_k=[(i, round(float(probs[i]), 4)) for i in ranked],
            model_version=self.model_version,
            latency_ms=round((time.perf_counter() - start) * 1000, 3),
        )


class MultiPredictor:
    """Several models on every sample: the first is the main model, the rest go to `Prediction.others`."""

    def __init__(self, predictors: list[Predictor]):
        if not predictors:
            raise ValueError("MultiPredictor needs at least one predictor")
        self.predictors = predictors
        self.class_set = predictors[0].class_set
        self.model_version = predictors[0].model_version

    def predict(self, sample: dict[str, Any]) -> Prediction:
        main, *others = (p.predict(sample) for p in self.predictors)
        return replace(main, others=tuple(others))


MODEL_DIR_ENV = "KANA_MODEL_DIR"
TRAINED_MODELS = ("offline_cnn", "online_bilstm")


def load_predictor(names: str | None = None, model_dir: str | Path | None = None) -> Predictor:
    """Create the predictor selected by `names` or KANA_PREDICTOR (default: mock).

    `names` is one name or a comma-separated list of trained models, the main model first,
    e.g. "offline_cnn,online_bilstm". Every trained model is read from `<model_dir>/<name>.npz`
    (`model_dir` or KANA_MODEL_DIR), a file exported by `kana_ml.model_bundle`."""
    names = (names or os.environ.get(PREDICTOR_ENV) or "mock").strip().lower()
    selected = [n.strip() for n in names.split(",") if n.strip()]
    if selected == ["mock"]:
        return MockPredictor()
    unknown = [n for n in selected if n not in TRAINED_MODELS]
    if unknown or not selected or len(set(selected)) != len(selected):
        raise ValueError(f"Unknown predictor {names!r}. Available: 'mock' or a comma-separated list of "
                         f"{', '.join(repr(n) for n in TRAINED_MODELS)} (main model first, each once).")
    model_dir = model_dir or os.environ.get(MODEL_DIR_ENV)
    if not model_dir:
        raise ValueError(f"predictor {names!r} needs a model directory ({MODEL_DIR_ENV})")
    predictors: list[Predictor] = []
    for name in selected:
        predictor = BundlePredictor(Path(model_dir) / f"{name}.npz")
        if predictor.kind != name:
            raise ValueError(f"{name}.npz holds a {predictor.kind!r} model")
        predictors.append(predictor)
    return predictors[0] if len(predictors) == 1 else MultiPredictor(predictors)
