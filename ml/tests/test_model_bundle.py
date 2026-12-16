"""The NumPy model files used by the app server and their predictors."""
import copy
import json
import sys
from pathlib import Path

import numpy as np
import pytest

from kana_ml.class_set import load_class_set
from kana_ml.inference import BundlePredictor, FusionPredictor, MultiPredictor, Predictor, load_predictor
from kana_ml.model_bundle import BUNDLE_FORMAT, NumpyBiLSTM, NumpyCNN, load_bundle
from kana_ml.preprocessing import OnlineConfig
from kana_ml.rasterize import OfflineConfig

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
    predictor = BundlePredictor(random_bundle(tmp_path / "m.npz"))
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
        BundlePredictor(random_bundle(tmp_path / "a.npz", version="kana46-v1"))
    chars = [c.character for c in load_class_set().classes]
    with pytest.raises(ValueError, match="classes"):
        BundlePredictor(random_bundle(tmp_path / "b.npz", characters=chars[::-1]))


def random_cnn_bundle(path: Path, filters: tuple[int, ...] = (4, 8), size: int = 16) -> Path:
    """An offline CNN model file with random weights, written without Keras."""
    rng = np.random.default_rng(0)
    raster = OfflineConfig(size=size, margin=2.0)
    arrays, c = {}, 1
    for i, f in enumerate(filters):
        arrays[f"conv{i}_kernel"] = rng.normal(0, 0.5, (3, 3, c, f)).astype(np.float32)
        arrays[f"conv{i}_bias"] = rng.normal(0, 0.1, f).astype(np.float32)
        c = f
    flat = (size // 2 ** len(filters)) ** 2 * c
    arrays["dense_kernel"] = rng.normal(0, 0.3, (flat, 92)).astype(np.float32)
    arrays["dense_bias"] = np.zeros(92, dtype=np.float32)
    meta = {"format": BUNDLE_FORMAT, "model": "offline_cnn", "model_version": "offline_cnn-test",
            "conv_layers": len(filters), "preprocessing": {**raster.to_dict(), "fingerprint": raster.fingerprint},
            "class_set_version": "kana92-v1", "characters": [c.character for c in load_class_set().classes]}
    with path.open("wb") as f:
        np.savez_compressed(f, meta=np.array(json.dumps(meta, ensure_ascii=False)), **arrays)
    return path


def test_cnn_predictor_output_fits_sample_schema(tmp_path):
    predictor = BundlePredictor(random_cnn_bundle(tmp_path / "c.npz"))
    assert isinstance(load_bundle(tmp_path / "c.npz"), NumpyCNN)
    prediction = predictor.predict(copy.deepcopy(SUBMISSION))
    assert prediction.model_version == "offline_cnn-test" and len(prediction.top_k) == 3
    assert validate_sample(SUBMISSION | {"inference": prediction.to_inference()}) == []


def test_loading_a_file_as_the_wrong_model_type_fails(tmp_path):
    with pytest.raises(ValueError, match="offline_cnn"):
        NumpyBiLSTM.load(random_cnn_bundle(tmp_path / "c.npz"))


def test_multi_predictor_keeps_the_main_model_first(tmp_path):
    main, other = BundlePredictor(random_cnn_bundle(tmp_path / "c.npz")), BundlePredictor(random_bundle(tmp_path / "m.npz"))
    multi = MultiPredictor([main, other])
    assert isinstance(multi, Predictor) and multi.model_version == "offline_cnn-test"
    prediction = multi.predict(copy.deepcopy(SUBMISSION))
    assert prediction.predicted_class_id == main.predict(copy.deepcopy(SUBMISSION)).predicted_class_id
    inference = prediction.to_inference()
    assert inference["model_version"] == "offline_cnn-test"
    assert [o["model_version"] for o in inference["other_models"]] == ["online_bilstm-test"]
    assert inference["other_models"][0]["predicted_class_id"] == other.predict(SUBMISSION).predicted_class_id
    assert validate_sample(SUBMISSION | {"inference": inference}) == []
    assert "other_models" not in main.predict(SUBMISSION).to_inference()


def test_load_predictor_reads_named_files_from_the_model_dir(tmp_path, monkeypatch):
    monkeypatch.delenv("KANA_MODEL_DIR", raising=False)
    with pytest.raises(ValueError, match="KANA_MODEL_DIR"):
        load_predictor("online_bilstm")
    random_bundle(tmp_path / "online_bilstm.npz")
    random_cnn_bundle(tmp_path / "offline_cnn.npz")
    monkeypatch.setenv("KANA_MODEL_DIR", str(tmp_path))
    assert load_predictor("online_bilstm").model_version == "online_bilstm-test"
    both = load_predictor(" offline_cnn , online_bilstm ")
    assert isinstance(both, MultiPredictor)
    assert [p.model_version for p in both.predictors] == ["offline_cnn-test", "online_bilstm-test"]
    for bad in ("offline_cnn,offline_cnn", "mock,online_bilstm", "cnn"):
        with pytest.raises(ValueError, match="Unknown predictor"):
            load_predictor(bad)
    (tmp_path / "x").mkdir()
    random_bundle(tmp_path / "x" / "offline_cnn.npz")
    with pytest.raises(ValueError, match="holds"):
        load_predictor("offline_cnn", tmp_path / "x")
    with pytest.raises(FileNotFoundError):
        load_predictor("online_bilstm", tmp_path / "missing")


def test_fusion_averages_both_models_and_keeps_them_as_others(tmp_path):
    cnn, lstm = BundlePredictor(random_cnn_bundle(tmp_path / "c.npz")), BundlePredictor(random_bundle(tmp_path / "m.npz"))
    fusion = FusionPredictor(cnn, lstm, weight=0.7)
    assert isinstance(fusion, Predictor)
    assert fusion.model_version == "fusion-w0.70-offline_cnn-test+online_bilstm-test"
    expected = 0.7 * cnn.predict_proba(SUBMISSION) + 0.3 * lstm.predict_proba(SUBMISSION)
    prediction = fusion.predict(copy.deepcopy(SUBMISSION))
    assert prediction.predicted_class_id == int(np.argmax(expected))
    assert prediction.score == pytest.approx(float(expected.max()), abs=1e-4)
    inference = prediction.to_inference()
    assert [o["model_version"] for o in inference["other_models"]] == ["offline_cnn-test", "online_bilstm-test"]
    assert inference["other_models"][1]["predicted_class_id"] == lstm.predict(SUBMISSION).predicted_class_id
    assert validate_sample(SUBMISSION | {"inference": inference}) == []
    assert FusionPredictor(cnn, lstm, 1.0).predict(SUBMISSION).predicted_class_id == cnn.predict(SUBMISSION).predicted_class_id
    with pytest.raises(ValueError, match="offline_cnn and an online_bilstm"):
        FusionPredictor(lstm, cnn)
    with pytest.raises(ValueError, match="weight"):
        FusionPredictor(cnn, lstm, 1.5)


def test_load_predictor_builds_the_fusion_from_both_files(tmp_path, monkeypatch):
    monkeypatch.delenv("KANA_FUSION_WEIGHT", raising=False)
    random_bundle(tmp_path / "online_bilstm.npz")
    random_cnn_bundle(tmp_path / "offline_cnn.npz")
    fusion = load_predictor("fusion", tmp_path)
    assert isinstance(fusion, FusionPredictor) and fusion.weight == 0.5
    assert load_predictor("fusion", tmp_path, 0.65).weight == 0.65
    monkeypatch.setenv("KANA_FUSION_WEIGHT", "0.8")
    assert load_predictor("fusion", tmp_path).weight == 0.8
    monkeypatch.setenv("KANA_FUSION_WEIGHT", "dużo")
    with pytest.raises(ValueError, match="KANA_FUSION_WEIGHT"):
        load_predictor("fusion", tmp_path)
    with pytest.raises(ValueError, match="Unknown predictor"):
        load_predictor("fusion,online_bilstm", tmp_path)
    (tmp_path / "only_cnn").mkdir()
    random_cnn_bundle(tmp_path / "only_cnn" / "offline_cnn.npz")
    with pytest.raises(FileNotFoundError):
        load_predictor("fusion", tmp_path / "only_cnn", 0.5)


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
    predictor = BundlePredictor(bundle)
    for s, row in zip(samples, expected):
        prediction = predictor.predict(s)
        assert prediction.predicted_class_id == int(np.argmax(row))
        assert prediction.score == pytest.approx(float(row.max()), abs=1e-4)
    got = NumpyBiLSTM.load(bundle).predict_proba(X[0, : int(mask[0].sum())])
    np.testing.assert_allclose(got, expected[0], atol=1e-5)


def test_numpy_cnn_matches_keras(tmp_path):
    pytest.importorskip("tensorflow")
    import keras

    from kana_ml.model_bundle import export_bundle
    from kana_ml.offline_model import CnnConfig, build_offline_cnn
    from kana_ml.rasterize import build_offline_dataset

    raster = OfflineConfig()
    keras.utils.set_random_seed(3)
    model = build_offline_cnn(raster.size, 92, CnnConfig(filters=(8, 16, 16, 32)))
    exp = tmp_path / "exp"
    exp.mkdir()
    model.save(exp / "model.keras")
    (exp / "config.json").write_text(json.dumps({
        "model": "offline_cnn", "preprocessing": {**raster.to_dict(), "fingerprint": raster.fingerprint},
        "manifest": {"dataset_fingerprint": "abc", "label_source": "expected"}}), encoding="utf-8")
    bundle = export_bundle(exp, tmp_path / "c.npz")

    samples = []
    for i, n_strokes in enumerate((1, 2, 3)):
        s = copy.deepcopy(SUBMISSION)
        s["sample_id"] = f"00000000-0000-4000-8000-{i:012d}"
        s["strokes"] = s["strokes"][:n_strokes]
        samples.append(s)
    images = build_offline_dataset(samples, raster)
    expected = model.predict({"image": images}, verbose=0)
    predictor = BundlePredictor(bundle)
    assert predictor.model_version.startswith("offline_cnn-exp-")
    for s, image, row in zip(samples, images, expected):
        np.testing.assert_allclose(NumpyCNN.load(bundle).predict_proba(image), row, atol=1e-5)
        prediction = predictor.predict(s)
        assert prediction.predicted_class_id == int(np.argmax(row))
