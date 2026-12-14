"""Offline CNN training on a tiny synthetic task. Skipped where TensorFlow is unavailable."""
import json

import numpy as np
import pytest

tf = pytest.importorskip("tensorflow")
try:
    import numpy.random  # noqa: F401
except ImportError as exc:  # pragma: no cover
    pytest.skip(f"numpy.random unavailable: {exc}", allow_module_level=True)

import keras  # noqa: E402
from test_train_online import FAST, synthetic  # noqa: E402

from kana_ml.offline_model import CnnConfig, build_offline_cnn  # noqa: E402
from kana_ml.rasterize import OfflineConfig, build_offline_dataset  # noqa: E402
from kana_ml.train_offline import train_offline  # noqa: E402

RASTER = OfflineConfig(size=32, margin=2)
SMALL = CnnConfig(filters=(8, 16), dropout=0.1, head_dropout=0.1)


def test_model_shapes_and_size_check():
    model = build_offline_cnn(64, 92)
    probs = model({"image": build_offline_dataset(synthetic(1, 0, 0))})
    assert probs.shape == (3, 92)
    np.testing.assert_allclose(np.asarray(probs).sum(axis=1), 1.0, rtol=1e-5)
    with pytest.raises(ValueError):
        build_offline_cnn(36, 92)        # 36 is not divisible by 2^4


def test_training_learns_and_writes_experiment_record(tmp_path):
    train, val = synthetic(12, writer=1, seed=1), synthetic(4, writer=2, seed=2)
    labels = {s["sample_id"]: s["task"]["expected_class_id"] for s in train + val}
    out = tmp_path / "run"
    summary = train_offline(train, val, labels, out, FAST, RASTER, SMALL)

    for name in ("config.json", "history.json", "summary.json", "model.keras"):
        assert (out / name).exists(), name
    assert summary["best_val_accuracy"] > 0.6          # 3 classes, chance = 0.33
    config = json.loads((out / "config.json").read_text(encoding="utf-8"))
    assert config["model"] == "offline_cnn"
    assert config["preprocessing"]["fingerprint"] == RASTER.fingerprint
    assert config["architecture"]["filters"] == [8, 16]
    assert "units" not in config["train"]
    reloaded = keras.models.load_model(out / "model.keras")
    assert reloaded.predict({"image": build_offline_dataset(val, RASTER)}, verbose=0).shape == (12, 92)
