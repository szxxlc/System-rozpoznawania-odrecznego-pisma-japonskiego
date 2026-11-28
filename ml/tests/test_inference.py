import copy
import json
import sys
from pathlib import Path

import pytest

from kana_ml.class_set import load_class_set
from kana_ml.inference import MockPredictor, Predictor, load_predictor

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "shared"))
from sample_validation import validate_sample  # noqa: E402

SUBMISSION = json.loads((REPO / "shared" / "examples" / "submission.json").read_text(encoding="utf-8"))


def sample_with_id(i: int) -> dict:
    s = copy.deepcopy(SUBMISSION)
    s["sample_id"] = f"00000000-0000-4000-8000-{i:012d}"
    return s


def test_class_set_matches_shared_file():
    cs = load_class_set()
    assert cs.version == "kana92-v1"
    assert len(cs) == 92
    assert cs.by_id(46).character == "ア"


def test_default_predictor_is_mock_and_satisfies_interface(monkeypatch):
    monkeypatch.delenv("KANA_PREDICTOR", raising=False)
    predictor = load_predictor()
    assert isinstance(predictor, MockPredictor)
    assert isinstance(predictor, Predictor)
    assert predictor.model_version == "mock"


def test_unknown_predictor_is_rejected(monkeypatch):
    monkeypatch.setenv("KANA_PREDICTOR", "online-bilstm")
    with pytest.raises(ValueError):
        load_predictor()


def test_mock_is_deterministic_per_sample():
    predictor = MockPredictor()
    a, b = predictor.predict(sample_with_id(1)), predictor.predict(sample_with_id(1))
    # latency is measured, so only the prediction itself must be identical
    assert (a.predicted_class_id, a.score, a.top_k) == (b.predicted_class_id, b.score, b.top_k)


@pytest.mark.parametrize("rate", [0.0, 1.0])
def test_mock_correct_rate_extremes(rate):
    predictor = MockPredictor(correct_rate=rate)
    expected = SUBMISSION["task"]["expected_class_id"]
    hits = [predictor.predict(sample_with_id(i)).predicted_class_id == expected for i in range(50)]
    assert all(hits) if rate == 1.0 else not any(hits)


def test_mock_output_fits_sample_schema():
    predictor = MockPredictor(correct_rate=0.5)
    for i in range(20):
        sample = sample_with_id(i)
        prediction = predictor.predict(sample)
        assert prediction.predicted_character == predictor.class_set.by_id(prediction.predicted_class_id).character
        assert prediction.top_k[0][0] == prediction.predicted_class_id
        record = sample | {"inference": prediction.to_inference()}
        assert validate_sample(record) == [], i
