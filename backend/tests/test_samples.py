import json
import sqlite3

import pytest
from conftest import EXAMPLES, load_example

INVALID_EXAMPLES = sorted((EXAMPLES / "invalid").glob("*.json"))


def stored_rows(settings) -> list[tuple]:
    with sqlite3.connect(settings.db_path) as connection:
        return connection.execute("SELECT sample_id, received_at FROM samples").fetchall()


def test_health(client):
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_valid_sample_is_stored(client, settings, submission):
    response = client.post("/api/samples", json=submission)

    assert response.status_code == 201
    assert response.json() == {"sample_id": submission["sample_id"]}
    rows = stored_rows(settings)
    assert len(rows) == 1
    assert rows[0][1] is not None


def test_schema_1_1_0_sample_is_stored(client, settings):
    sample = load_example("submission_v1_1.json")

    response = client.post("/api/samples", json=sample)

    assert response.status_code == 201
    assert len(stored_rows(settings)) == 1


def test_schema_1_1_0_sample_without_stroke_order_shown_is_rejected(client, settings):
    sample = load_example("submission_v1_1.json")
    del sample["task"]["stroke_order_shown"]

    assert client.post("/api/samples", json=sample).status_code == 422
    assert stored_rows(settings) == []


def test_stored_submission_equals_sent(client, settings, submission):
    client.post("/api/samples", json=submission)

    with sqlite3.connect(settings.db_path) as connection:
        (stored,) = connection.execute("SELECT submission FROM samples").fetchone()
    assert json.loads(stored) == submission


def test_identical_resubmission_is_idempotent(client, settings, submission):
    client.post("/api/samples", json=submission)
    response = client.post("/api/samples", json=submission)

    assert response.status_code == 200
    assert response.json() == {"sample_id": submission["sample_id"]}
    assert len(stored_rows(settings)) == 1


def test_same_id_with_different_content_conflicts(client, settings, submission):
    client.post("/api/samples", json=submission)
    changed = {**submission, "app_version": "9.9.9"}

    response = client.post("/api/samples", json=changed)

    assert response.status_code == 409
    assert response.json() == {"detail": "sample_id already exists with different content"}
    assert len(stored_rows(settings)) == 1


@pytest.mark.parametrize("path", INVALID_EXAMPLES, ids=lambda p: p.stem)
def test_invalid_examples_are_rejected(client, settings, path):
    response = client.post("/api/samples", json=load_example("invalid", path.name))

    assert response.status_code == 422
    detail = response.json()["detail"]
    assert isinstance(detail, list) and detail
    assert all(isinstance(item, str) for item in detail)
    assert stored_rows(settings) == []


def test_invalid_examples_exist():
    assert INVALID_EXAMPLES


def test_unknown_class_is_rejected(client, submission):
    submission["task"]["expected_class_id"] = 92

    assert client.post("/api/samples", json=submission).status_code == 422


def test_server_set_fields_are_rejected(client, settings):
    response = client.post("/api/samples", json=load_example("record.json"))

    assert response.status_code == 422
    assert len(response.json()["detail"]) >= 1
    assert stored_rows(settings) == []


@pytest.mark.parametrize("field", ["inference", "feedback", "review"])
def test_each_server_set_field_is_rejected(client, submission, field):
    submission[field] = None

    assert client.post("/api/samples", json=submission).status_code == 422


@pytest.mark.parametrize("content", [b"{not json", b"[1, 2]", b'"text"'])
def test_non_object_or_invalid_json_is_rejected(client, content):
    response = client.post(
        "/api/samples", content=content, headers={"Content-Type": "application/json"}
    )

    assert response.status_code == 422
    assert isinstance(response.json()["detail"], list)


def test_oversized_body_with_content_length(client, settings):
    body = b" " * (settings.max_body_bytes + 1)

    response = client.post("/api/samples", content=body)

    assert response.status_code == 413
    assert response.json() == {"detail": "request body too large"}


def test_oversized_streamed_body_without_content_length(client, settings):
    def chunks():
        for _ in range(settings.max_body_bytes // 1000 + 2):
            yield b" " * 1000

    response = client.post("/api/samples", content=chunks())

    assert response.status_code == 413
    assert response.json() == {"detail": "request body too large"}
