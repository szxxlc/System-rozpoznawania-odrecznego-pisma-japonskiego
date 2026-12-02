import pytest
from conftest import consent_body, record_consent

CODE = "C0FF-EE00-1234"  # first 12 hex digits of the example submission's writer_id


def lookup(client, code):
    return client.post("/api/writers/lookup", json={"code": code})


def progress(client, writer_id):
    return client.post("/api/writers/progress", json={"writer_id": writer_id})


def add_consent(client, writer_id):
    body = {"writer_id": writer_id, "consent_version": "1", "accepted_at": "2026-05-01T10:00:00Z"}
    assert client.post("/api/consents", json=body).status_code == 201


def send_sample(client, submission, sample_id, class_id, character):
    sample = {
        **submission,
        "sample_id": sample_id,
        "task": {
            **submission["task"],
            "expected_class_id": class_id,
            "expected_character": character,
        },
    }
    assert client.post("/api/samples", json=sample).status_code == 201


def test_lookup_finds_writer_with_consent(client, submission):
    response = lookup(client, CODE)

    assert response.status_code == 200
    assert response.json() == {"writer_id": submission["writer_id"]}


@pytest.mark.parametrize(
    "code", ["c0ffee001234", "c0ff-ee00-1234", " C0FF EE00 1234 ", "c0Ff-EE00-1234"]
)
def test_lookup_ignores_case_hyphens_and_spaces(client, submission, code):
    assert lookup(client, code).json() == {"writer_id": submission["writer_id"]}


def test_unknown_code_is_not_found(client):
    response = lookup(client, "0000-0000-0000")

    assert response.status_code == 404
    assert "detail" in response.json()


def test_withdrawn_writer_looks_like_unknown(client, submission):
    unknown = lookup(client, "0000-0000-0000")
    client.post("/api/consents/withdraw", json={"writer_id": submission["writer_id"]})

    response = lookup(client, CODE)

    assert response.status_code == 404
    assert response.json() == unknown.json()


def test_ambiguous_code_is_a_conflict(client):
    other = "c0ffee00-1234-4abc-8def-ffffffffffff"
    add_consent(client, other)

    response = lookup(client, CODE)

    assert response.status_code == 409


def test_withdrawn_writer_does_not_make_code_ambiguous(client):
    other = "c0ffee00-1234-4abc-8def-ffffffffffff"
    add_consent(client, other)
    client.post("/api/consents/withdraw", json={"writer_id": other})

    assert lookup(client, CODE).status_code == 200


def test_writer_with_several_consent_versions_is_one_match(client, submission):
    client.post("/api/consents", json=consent_body(submission, consent_version="2"))

    assert lookup(client, CODE).status_code == 200


@pytest.mark.parametrize(
    "code", ["", "C0FF-EE00", "C0FF-EE00-1234-5", "ZZZZ-ZZZZ-ZZZZ", "C0FF-EE00-123"]
)
def test_malformed_code_is_rejected(client, code):
    assert lookup(client, code).status_code == 422


def test_lookup_rejects_missing_code_and_extra_fields(client):
    assert client.post("/api/writers/lookup", json={}).status_code == 422
    assert client.post("/api/writers/lookup", json={"code": CODE, "x": 1}).status_code == 422


def test_progress_merges_samples_of_several_devices(client, submission):
    record_consent(client, submission)
    # Two "devices": separate submission sets (own sessions) under the same writer_id.
    send_sample(client, submission, "00000000-0000-4000-8000-000000000001", 46, "ア")
    laptop = {**submission, "session_id": "11111111-1111-4111-8111-111111111111"}
    send_sample(client, laptop, "00000000-0000-4000-8000-000000000002", 0, "あ")
    send_sample(client, laptop, "00000000-0000-4000-8000-000000000003", 46, "ア")

    response = progress(client, submission["writer_id"])

    assert response.status_code == 200
    assert response.json() == {"class_ids": [0, 46], "count": 2}


def test_progress_ignores_other_writers(client, submission):
    other = "22222222-2222-4222-8222-222222222222"
    add_consent(client, other)
    send_sample(
        client, {**submission, "writer_id": other}, "00000000-0000-4000-8000-000000000009", 0, "あ"
    )

    assert progress(client, submission["writer_id"]).json() == {"class_ids": [], "count": 0}


def test_progress_of_unknown_writer_is_empty(bare_client):
    response = progress(bare_client, "33333333-3333-4333-8333-333333333333")

    assert response.status_code == 200
    assert response.json() == {"class_ids": [], "count": 0}


def test_progress_rejects_malformed_writer_id(bare_client):
    assert progress(bare_client, "not-a-uuid").status_code == 422
