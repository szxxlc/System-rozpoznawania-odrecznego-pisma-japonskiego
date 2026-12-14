"""The NumPy model file used by the app server and its predictor."""
import copy
import json
import sys
from pathlib import Path

import numpy as np
import pytest

from kana_ml.class_set import load_class_set
from kana_ml.inference import OnlineBiLSTMPredictor, Predictor, load_predictor
from kana_ml.model_bundle import BUNDLE_FORMAT, NumpyBiLSTM
from kana_ml.preprocessing import OnlineConfig

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "shared"))
from sample_validation import validate_sample  # noqa: E402

SUBMISSION = json.loads((REPO / "shared" / "examples" / "submission.json").read_text(encoding="utf-8"))


def random_bundle(path: Path, units: int = 8, layers: int = 2, characters: list[str] | None = None,
                  version: str = "kana92-v1") -> Path:
    """A model file with random weights, written without Keras."""
    rng = np.random.default_rng(0)
    online = OnlineConfig()
    arrays, n_in = {}, len(online.features)
    for i in range(layers):
        for d in ("fw", "bw"):
            arrays[f"l{i}_{d}_kernel"] = rng.normal(0, 0.3, (n_in, 4 * units)).astype(np.float32)
            arrays[f"l{i}_{d}_recurrent"] = rng.normal(0, 0.3, (units, 4 * units)).astype(np.float32)
            arrays[f"l{i}_{d}_bias"] = rng.normal(0, 0.1, 4 * units).astype(np.float32)
        n_in = 2 * units
    arrays["dense_kernel"] = rng.normal(0, 0.3, (2 * units, 92)).astype(np.float32)
    arrays["dense_bias"] = np.zeros(92, dtype=np.float32)
    meta = {"format": BUNDLE_FORMAT, "model": "online_bilstm", "model_version": "online_bilstm-test", "layers": layers,
            "preprocessing": {**online.to_dict(), "fingerprint": online.fingerprint}, "class_set_version": version,
            "characters": characters or [c.character for c in load_class_set().classes]}
    with path.open("wb") as f:
        np.savez_compressed(f, meta=np.array(json.dumps(meta, ensure_ascii=False)), **arrays)
    return path


def test_predictor_output_fits_sample_schema(tmp_path):
    predictor = OnlineBiLSTMPredictor(random_bundle(tmp_path / "m.npz"))
    assert isinstance(predictor, Predictor)
    prediction = predictor.predict(copy.deepcopy(SUBMISSION))
    assert prediction.model_version == "online_bilstm-test"
    assert prediction.top_k[0][0] == prediction.predicted_class_id and len(prediction.top_k) == 3
    assert prediction.score == prediction.top_k[0][1] and 0 < prediction.score <= 1
    assert prediction.latency_ms > 0
    assert validate_sample(SUBMISSION | {"inference": prediction.to_inference()}) == []


def test_probabilities_sum_to_one_and_ignore_nothing_but_padding(tmp_path):
    model = NumpyBiLSTM.load(random_bundle(tmp_path / "m.npz"))
    seq = np.random.default_rng(1).normal(size=(30, 7)).astype(np.float32)
    probs = model.predict_proba(seq)
    assert probs.shape == (92,) and probs.sum() == pytest.approx(1.0, abs=1e-5)
    assert not np.allclose(probs, model.predict_proba(seq[:20]))


def test_model_with_other_classes_is_refused(tmp_path):
    with pytest.raises(ValueError, match="classes"):
        OnlineBiLSTMPredictor(random_bundle(tmp_path / "a.npz", version="kana46-v1"))
    chars = [c.character for c in load_class_set().classes]
    with pytest.raises(ValueError, match="classes"):
        OnlineBiLSTMPredictor(random_bundle(tmp_path / "b.npz", characters=chars[::-1]))


def test_load_predictor_needs_a_model_file(tmp_path, monkeypatch):
    monkeypatch.delenv("KANA_MODEL_PATH", raising=False)
    with pytest.raises(ValueError, match="KANA_MODEL_PATH"):
        load_predictor("online_bilstm")
    monkeypatch.setenv("KANA_MODEL_PATH", str(random_bundle(tmp_path / "m.npz")))
    assert load_predictor("online_bilstm").model_version == "online_bilstm-test"


def test_numpy_model_matches_keras(tmp_path):
    pytest.importorskip("tensorflow")
    import keras

    from kana_ml.model_bundle import export_bundle
    from kana_ml.online_model import build_online_bilstm
    from kana_ml.preprocessing import build_online_dataset

    online = OnlineConfig()
    keras.utils.set_random_seed(3)
    model = build_online_bilstm(online.max_len, len(online.features), 92, units=16, layers=2)
    exp = tmp_path / "exp"
    exp.mkdir()
    model.save(exp / "model.keras")
    (exp / "config.json").write_text(json.dumps({
        "model": "online_bilstm", "preprocessing": {**online.to_dict(), "fingerprint": online.fingerprint},
        "manifest": {"dataset_fingerprint": "abc", "label_source": "expected"}}), encoding="utf-8")
    bundle = export_bundle(exp, tmp_path / "m.npz")

    samples = []
    for i, n_strokes in enumerate((1, 2, 3)):
        s = copy.deepcopy(SUBMISSION)
        s["sample_id"] = f"00000000-0000-4000-8000-{i:012d}"
        s["strokes"] = s["strokes"][:n_strokes] if len(s["strokes"]) >= n_strokes else s["strokes"]
        samples.append(s)
    X, mask = build_online_dataset(samples, online)
    expected = model.predict({"points": X, "mask": mask}, verbose=0)
    predictor = OnlineBiLSTMPredictor(bundle)
    for s, row in zip(samples, expected):
        prediction = predictor.predict(s)
        assert prediction.predicted_class_id == int(np.argmax(row))
        assert prediction.score == pytest.approx(float(row.max()), abs=1e-4)
    got = NumpyBiLSTM.load(bundle).predict_proba(X[0, : int(mask[0].sum())])
    np.testing.assert_allclose(got, expected[0], atol=1e-5)
