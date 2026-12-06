"""Training pipeline on a tiny synthetic task. Skipped where TensorFlow (or numpy.random) is unavailable."""
import copy
import json
import random
from pathlib import Path

import numpy as np
import pytest

tf = pytest.importorskip("tensorflow")
try:
    import numpy.random  # noqa: F401  (Keras seeds it; blocked by some OS application-control policies)
except ImportError as exc:  # pragma: no cover
    pytest.skip(f"numpy.random unavailable: {exc}", allow_module_level=True)

import keras  # noqa: E402

from kana_ml.online_model import MaskedMean, build_online_bilstm  # noqa: E402
from kana_ml.preprocessing import OnlineConfig, build_online_dataset  # noqa: E402
from kana_ml.train_online import TrainConfig, train_online  # noqa: E402

REPO = Path(__file__).resolve().parents[2]
BASE = json.loads((REPO / "shared" / "examples" / "submission.json").read_text(encoding="utf-8"))
SHAPES = {  # class id -> one stroke, clearly different directions
    0: [(0, 50), (100, 50)],
    1: [(50, 0), (50, 100)],
    2: [(0, 0), (100, 100)],
}


def synthetic(n_per_class: int, writer: int, seed: int) -> list[dict]:
    rng = random.Random(seed)
    out = []
    for cls, (a, b) in SHAPES.items():
        for k in range(n_per_class):
            pts = [(a[0] + (b[0] - a[0]) * i / 9 + rng.gauss(0, 3), a[1] + (b[1] - a[1]) * i / 9 + rng.gauss(0, 3))
                   for i in range(10)]
            s = copy.deepcopy(BASE)
            s["sample_id"] = f"00000000-0000-4000-8{writer:03d}-{cls * 1000 + k:012d}"
            s["writer_id"] = f"00000000-0000-4000-9000-{writer:012d}"
            s["strokes"] = [{"points": [{"x": x, "y": y, "t": 10.0 * i, "p": None} for i, (x, y) in enumerate(pts)]}]
            s["task"] = {**s["task"], "expected_class_id": cls}
            out.append(s)
    return out


ONLINE = OnlineConfig(resample_step=0.1, max_len=32)
# tiny model with a higher learning rate so the synthetic task is learned in a few seconds
FAST = TrainConfig(units=16, layers=1, max_epochs=40, patience=15, batch_size=8, learning_rate=1e-2)


def test_masked_mean_ignores_padding():
    values = np.array([[[1.0], [3.0], [100.0]]], dtype="float32")
    mask = np.array([[True, True, False]])
    assert float(MaskedMean()([values, mask])[0, 0]) == pytest.approx(2.0)


def test_model_ignores_whatever_is_in_the_padding():
    keras.utils.set_random_seed(0)
    model = build_online_bilstm(max_len=256, n_features=7, n_classes=92, units=8, layers=2, dropout=0.0)
    X, mask = build_online_dataset([BASE], OnlineConfig(max_len=256))
    n = int(mask.sum())
    assert n < 256
    garbage = X.copy()
    garbage[0, n:] = 123.0
    a = model.predict({"points": X, "mask": mask}, verbose=0)
    b = model.predict({"points": garbage, "mask": mask}, verbose=0)
    np.testing.assert_allclose(a, b, atol=1e-6)


def test_model_shapes():
    model = build_online_bilstm(max_len=32, n_features=7, n_classes=92, units=8, layers=2)
    X, mask = build_online_dataset(synthetic(1, 0, 0), ONLINE)
    probs = model({"points": X, "mask": mask})
    assert probs.shape == (3, 92)
    np.testing.assert_allclose(np.asarray(probs).sum(axis=1), 1.0, rtol=1e-5)


def test_training_learns_and_writes_experiment_record(tmp_path):
    train, val = synthetic(12, writer=1, seed=1), synthetic(4, writer=2, seed=2)
    labels = {s["sample_id"]: s["task"]["expected_class_id"] for s in train + val}
    out = tmp_path / "run"
    summary = train_online(train, val, labels, out, FAST, ONLINE, extra_meta={"note": "synthetic"})

    for name in ("config.json", "history.json", "summary.json", "model.keras"):
        assert (out / name).exists(), name
    assert summary["best_val_accuracy"] > 0.6          # 3 classes, chance = 0.33
    assert summary["train_time_s"] > 0 and summary["parameters"] > 0
    config = json.loads((out / "config.json").read_text(encoding="utf-8"))
    assert config["preprocessing"]["fingerprint"] == ONLINE.fingerprint
    assert config["counts"] == {"train": 36, "val": 12, "train_writers": 1, "val_writers": 1}
    assert config["note"] == "synthetic"

    reloaded = keras.models.load_model(out / "model.keras")
    X, mask = build_online_dataset(val, ONLINE)
    assert reloaded.predict({"points": X, "mask": mask}, verbose=0).shape == (12, 92)


def test_existing_experiment_directory_is_never_overwritten(tmp_path):
    (tmp_path / "run").mkdir()
    data = synthetic(2, 1, 1)
    with pytest.raises(FileExistsError):
        train_online(data, data, {s["sample_id"]: 0 for s in data}, tmp_path / "run", FAST, ONLINE)
