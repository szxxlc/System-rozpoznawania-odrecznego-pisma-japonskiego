import json
import sqlite3
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

import pytest
from conftest import load_example, record_consent
from fastapi.testclient import TestClient
from kana_ml.class_set import load_class_set
from kana_ml.inference import Prediction
from sample_validation import validate_sample

from kana_backend.config import Settings
from kana_backend.main import create_app

CLASSES = load_class_set()
A_ID = next(c.id for c in CLASSES.classes if c.character == "あ")
O_ID = next(c.id for c in CLASSES.classes if c.character == "お")


class StubPredictor:
    model_version = "stub"
    class_set = CLASSES

    def __init__(self, class_id: int):
        self.class_id = class_id
        self.calls = 0

    def predict(self, sample: dict) -> Prediction:
        self.calls += 1
        return Prediction(
            predicted_class_id=self.class_id,
            predicted_character=CLASSES.by_id(self.class_id).character,
            score=0.9,
            top_k=[(self.class_id, 0.9)],
            model_version=self.model_version,
            latency_ms=1.0,
        )


class FailingPredictor(StubPredictor):
    def predict(self, sample: dict) -> Prediction:
        raise RuntimeError("model crashed")


class InvalidPredictor(StubPredictor):
    def predict(self, sample: dict) -> Prediction:
        prediction = super().predict(sample)
        return Prediction(**{**prediction.__dict__, "predicted_character": "?"})


@contextmanager
def make_client(settings, predictor) -> Iterator[TestClient]:
    """Client of an app with the given predictor; the example writer has consented."""
    with TestClient(create_app(settings, predictor=predictor)) as client:
        record_consent(client, load_example("submission.json"))
        yield client


@pytest.fixture
def a_sample(submission) -> dict:
    return {
        **submission,
        "sample_id": str(uuid.uuid4()),
        "task": {**submission["task"], "expected_class_id": A_ID, "expected_character": "あ"},
    }


@pytest.fixture
def predictor() -> StubPredictor:
    return StubPredictor(O_ID)


@pytest.fixture
def stub_client(settings, predictor):
    with make_client(settings, predictor) as client:
        yield client


def predict(client, sample_id):
    return client.post(f"/api/samples/{sample_id}/predict")


def feedback(client, sample_id, decision=True):
    return client.post(
        f"/api/samples/{sample_id}/feedback", json={"user_final_marked_correct": decision}
    )


def stored_columns(settings, sample_id) -> dict:
    with sqlite3.connect(settings.db_path) as connection:
        connection.row_factory = sqlite3.Row
        row = connection.execute("SELECT * FROM samples WHERE sample_id = ?", (sample_id,))
        return dict(row.fetchone())


def test_wrong_prediction_keeps_expected_and_predicted_characters(stub_client, settings, a_sample):
    stub_client.post("/api/samples", json=a_sample)

    response = predict(stub_client, a_sample["sample_id"])

    assert response.status_code == 200
    assert response.json()["predicted_class_id"] == O_ID
    assert response.json()["predicted_character"] == "お"
    stored = stored_columns(settings, a_sample["sample_id"])
    assert json.loads(stored["submission"])["task"]["expected_character"] == "あ"
    assert stored["expected_class_id"] == A_ID


def test_predict_twice_returns_same_inference_and_calls_model_once(
    stub_client, predictor, a_sample
):
    stub_client.post("/api/samples", json=a_sample)

    first = predict(stub_client, a_sample["sample_id"])
    second = predict(stub_client, a_sample["sample_id"])

    assert second.status_code == 200
    assert second.json() == first.json()
    assert predictor.calls == 1


def test_default_mock_predictor_from_settings(settings, a_sample):
    with TestClient(create_app(settings)) as client:
        record_consent(client, a_sample)
        client.post("/api/samples", json=a_sample)
        response = predict(client, a_sample["sample_id"])

    assert response.status_code == 200
    assert response.json()["model_version"] == "mock"


def test_trained_model_predictor_from_settings(tmp_path, a_sample):
    import sys

    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "ml" / "tests"))
    from test_model_bundle import random_bundle, random_cnn_bundle

    models = tmp_path / "models"
    models.mkdir()
    random_bundle(models / "online_bilstm.npz")
    random_cnn_bundle(models / "offline_cnn.npz")
    settings = Settings(
        _env_file=None,
        data_dir=tmp_path / "data",
        predictor="offline_cnn,online_bilstm",
        model_dir=models,
    )
    with TestClient(create_app(settings)) as client:
        record_consent(client, a_sample)
        client.post("/api/samples", json=a_sample)
        response = predict(client, a_sample["sample_id"])
        feedback = client.post(
            f"/api/samples/{a_sample['sample_id']}/feedback",
            json={"user_final_marked_correct": True},
        )

    assert response.status_code == 200
    body = response.json()
    assert body["model_version"] == "offline_cnn-test"
    assert body["latency_ms"] > 0
    [other] = body["other_models"]
    assert other["model_version"] == "online_bilstm-test"
    assert other["latency_ms"] > 0
    # The main model alone decides whether the AI marked the writing correct.
    expected = a_sample["task"]["expected_class_id"]
    assert feedback.json()["ai_marked_correct"] == (body["predicted_class_id"] == expected)


def test_trained_model_predictor_without_model_dir_fails_at_startup(tmp_path):
    settings = Settings(_env_file=None, data_dir=tmp_path, predictor="online_bilstm")
    with pytest.raises(ValueError, match="KANA_MODEL_DIR"):
        create_app(settings)


def test_predict_unknown_sample(stub_client):
    response = predict(stub_client, "missing")

    assert response.status_code == 404
    assert response.json() == {"detail": "sample not found"}


def test_failed_prediction_keeps_sample_and_can_be_retried(settings, a_sample):
    with make_client(settings, FailingPredictor(O_ID)) as client:
        client.post("/api/samples", json=a_sample)
        response = predict(client, a_sample["sample_id"])
    assert response.status_code == 503
    assert response.json() == {"detail": "prediction failed"}
    assert stored_columns(settings, a_sample["sample_id"])["inference"] is None

    with make_client(settings, StubPredictor(A_ID)) as client:
        retry = predict(client, a_sample["sample_id"])
    assert retry.status_code == 200
    assert retry.json()["predicted_character"] == "あ"


def test_invalid_prediction_is_not_stored(settings, a_sample):
    with make_client(settings, InvalidPredictor(O_ID)) as client:
        client.post("/api/samples", json=a_sample)
        response = predict(client, a_sample["sample_id"])

    assert response.status_code == 503
    assert stored_columns(settings, a_sample["sample_id"])["inference"] is None


def test_feedback_unknown_sample(stub_client):
    response = feedback(stub_client, "missing")

    assert response.status_code == 404
    assert response.json() == {"detail": "sample not found"}


def test_feedback_before_prediction_conflicts(stub_client, a_sample):
    stub_client.post("/api/samples", json=a_sample)

    response = feedback(stub_client, a_sample["sample_id"])

    assert response.status_code == 409
    assert response.json() == {"detail": "sample has no prediction yet"}


@pytest.mark.parametrize(
    ("predicted_id", "ai_correct"), [(A_ID, True), (O_ID, False)], ids=["correct", "incorrect"]
)
def test_server_computes_ai_marked_correct(settings, a_sample, predicted_id, ai_correct):
    with make_client(settings, StubPredictor(predicted_id)) as client:
        client.post("/api/samples", json=a_sample)
        predict(client, a_sample["sample_id"])
        response = feedback(client, a_sample["sample_id"], decision=True)

    assert response.status_code == 200
    assert response.json()["ai_marked_correct"] is ai_correct
    assert response.json()["user_final_marked_correct"] is True
    assert response.json()["created_at"].endswith("Z")


def test_feedback_does_not_change_inference_and_record_is_valid(stub_client, settings, a_sample):
    stub_client.post("/api/samples", json=a_sample)
    inference = predict(stub_client, a_sample["sample_id"]).json()

    response = feedback(stub_client, a_sample["sample_id"], decision=True)

    assert predict(stub_client, a_sample["sample_id"]).json() == inference
    stored = stored_columns(settings, a_sample["sample_id"])
    assert json.loads(stored["submission"])["task"]["expected_character"] == "あ"
    record = {**a_sample, "inference": inference, "feedback": response.json()}
    assert validate_sample(record) == []


def test_identical_feedback_is_idempotent_and_different_one_conflicts(stub_client, a_sample):
    stub_client.post("/api/samples", json=a_sample)
    predict(stub_client, a_sample["sample_id"])
    first = feedback(stub_client, a_sample["sample_id"], decision=False)

    same = feedback(stub_client, a_sample["sample_id"], decision=False)
    different = feedback(stub_client, a_sample["sample_id"], decision=True)

    assert same.status_code == 200
    assert same.json() == first.json()
    assert different.status_code == 409
    assert different.json() == {"detail": "feedback already recorded with a different decision"}
    assert feedback(stub_client, a_sample["sample_id"], decision=False).json() == first.json()


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"user_final_marked_correct": "yes"},
        {"user_final_marked_correct": 1},
        {"user_final_marked_correct": True, "extra": 1},
    ],
    ids=["missing", "string", "integer", "extra-field"],
)
def test_invalid_feedback_body(stub_client, a_sample, body):
    stub_client.post("/api/samples", json=a_sample)
    predict(stub_client, a_sample["sample_id"])

    response = stub_client.post(f"/api/samples/{a_sample['sample_id']}/feedback", json=body)

    assert response.status_code == 422
    detail = response.json()["detail"]
    assert isinstance(detail, list) and detail
    assert all(isinstance(item, str) for item in detail)
