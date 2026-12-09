import sqlite3

import pytest
from conftest import consent_body, record_consent

WRITER = "11111111-1111-4111-8111-111111111111"
OTHER_WRITER = "22222222-2222-4222-8222-222222222222"
BODY = {"writer_id": WRITER, "consent_version": "1", "accepted_at": "2026-05-01T10:00:00+02:00"}


def withdraw(client, writer_id=WRITER):
    return client.post("/api/consents/withdraw", json={"writer_id": writer_id})


def stored_consents(settings) -> list[tuple]:
    with sqlite3.connect(settings.db_path) as connection:
        return connection.execute(
            "SELECT writer_id, consent_version, accepted_at, withdrawn_at FROM consents"
        ).fetchall()


def test_new_consent_is_recorded(bare_client, settings):
    response = bare_client.post("/api/consents", json=BODY)

    assert response.status_code == 201
    record = response.json()
    assert {k: record[k] for k in BODY} == BODY  # accepted_at is kept exactly as sent
    assert record["received_at"].endswith("Z")
    assert record["withdrawn_at"] is None
    assert stored_consents(settings) == [(WRITER, "1", BODY["accepted_at"], None)]


def test_repeated_consent_returns_the_first_record(bare_client, settings):
    first = bare_client.post("/api/consents", json=BODY).json()

    response = bare_client.post(
        "/api/consents", json={**BODY, "accepted_at": "2026-06-01T10:00:00Z"}
    )

    assert response.status_code == 200
    assert response.json() == first
    assert len(stored_consents(settings)) == 1


def test_each_consent_version_has_its_own_record(bare_client, settings):
    bare_client.post("/api/consents", json=BODY)

    response = bare_client.post("/api/consents", json={**BODY, "consent_version": "2"})

    assert response.status_code == 201
    assert len(stored_consents(settings)) == 2


@pytest.mark.parametrize(
    "changes",
    [
        {"writer_id": "not-a-uuid"},
        {"writer_id": "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"},
        {"consent_version": ""},
        {"consent_version": "x" * 33},
        {"language": "de"},
        {"language": ""},
        {"accepted_at": "2026-05-01T10:00:00"},
        {"accepted_at": "yesterday"},
        {"accepted_at": 5},
        {"extra": "field"},
    ],
    ids=lambda c: next(iter(c)) + "=" + str(next(iter(c.values())))[:8],
)
def test_invalid_consent_is_unprocessable(bare_client, settings, changes):
    response = bare_client.post("/api/consents", json={**BODY, **changes})

    assert response.status_code == 422
    assert all(isinstance(item, str) for item in response.json()["detail"])
    assert stored_consents(settings) == []


def test_missing_field_is_unprocessable(bare_client):
    body = {k: v for k, v in BODY.items() if k != "accepted_at"}
    assert bare_client.post("/api/consents", json=body).status_code == 422


def test_withdrawal_sets_the_time_and_counts_rows(bare_client, settings):
    bare_client.post("/api/consents", json=BODY)
    bare_client.post("/api/consents", json={**BODY, "consent_version": "2"})
    bare_client.post("/api/consents", json={**BODY, "writer_id": OTHER_WRITER})

    response = withdraw(bare_client)

    assert response.status_code == 200
    assert response.json() == {"writer_id": WRITER, "withdrawn": 2}
    withdrawn = {row[0]: row[3] for row in stored_consents(settings)}
    assert withdrawn[WRITER] is not None
    assert withdrawn[OTHER_WRITER] is None


def test_withdrawal_is_idempotent_and_keeps_the_first_time(bare_client, settings):
    bare_client.post("/api/consents", json=BODY)
    withdraw(bare_client)
    first_time = stored_consents(settings)[0][3]

    response = withdraw(bare_client)

    assert response.json() == {"writer_id": WRITER, "withdrawn": 0}
    assert stored_consents(settings)[0][3] == first_time


def test_withdrawal_of_an_unknown_writer_looks_the_same(bare_client):
    response = withdraw(bare_client, OTHER_WRITER)

    assert response.status_code == 200
    assert response.json() == {"writer_id": OTHER_WRITER, "withdrawn": 0}


@pytest.mark.parametrize("body", [{}, {"writer_id": "x"}, {"writer_id": WRITER, "extra": 1}])
def test_invalid_withdrawal_is_unprocessable(bare_client, body):
    assert bare_client.post("/api/consents/withdraw", json=body).status_code == 422


def test_accepting_again_after_withdrawal_conflicts(bare_client, settings):
    bare_client.post("/api/consents", json=BODY)
    withdraw(bare_client)

    response = bare_client.post("/api/consents", json=BODY)

    assert response.status_code == 409
    assert response.json() == {"detail": "consent was withdrawn for this writer"}
    assert stored_consents(settings)[0][3] is not None


# --- samples need a consent -----------------------------------------------------------------


def test_sample_without_consent_is_forbidden(bare_client, settings, submission):
    response = bare_client.post("/api/samples", json=submission)

    assert response.status_code == 403
    assert response.json() == {"detail": "consent not recorded"}
    with sqlite3.connect(settings.db_path) as connection:
        assert connection.execute("SELECT COUNT(*) FROM samples").fetchone() == (0,)


def test_sample_with_consent_is_stored(bare_client, submission):
    record_consent(bare_client, submission)

    assert bare_client.post("/api/samples", json=submission).status_code == 201


def test_invalid_sample_is_reported_before_the_consent_check(bare_client, submission):
    assert bare_client.post("/api/samples", json={**submission, "strokes": []}).status_code == 422


def test_consent_of_another_version_does_not_cover_the_sample(bare_client, submission):
    bare_client.post("/api/consents", json=consent_body(submission, consent_version="0"))

    assert bare_client.post("/api/samples", json=submission).status_code == 403


def test_consent_of_another_writer_does_not_cover_the_sample(bare_client, submission):
    bare_client.post("/api/consents", json=consent_body(submission, writer_id=OTHER_WRITER))

    assert bare_client.post("/api/samples", json=submission).status_code == 403


def test_new_sample_after_withdrawal_is_forbidden(client, submission):
    assert client.post("/api/samples", json=submission).status_code == 201
    withdraw(client, submission["writer_id"])
    another = {**submission, "sample_id": "33333333-3333-4333-8333-333333333333"}

    response = client.post("/api/samples", json=another)

    assert response.status_code == 403
    assert response.json() == {"detail": "consent not recorded"}


def test_resending_a_stored_sample_after_withdrawal_stays_idempotent(client, submission):
    client.post("/api/samples", json=submission)
    withdraw(client, submission["writer_id"])

    response = client.post("/api/samples", json=submission)

    assert response.status_code == 200
    assert response.json() == {"sample_id": submission["sample_id"]}


@pytest.mark.parametrize("language", ["pl", "en"])
def test_language_of_the_accepted_text_is_stored_and_returned(bare_client, settings, language):
    response = bare_client.post("/api/consents", json={**BODY, "language": language})

    assert response.status_code == 201
    assert response.json()["language"] == language
    with sqlite3.connect(settings.db_path) as connection:
        assert connection.execute("SELECT language FROM consents").fetchall() == [(language,)]


def test_language_is_optional_and_null_when_absent(bare_client, settings):
    response = bare_client.post("/api/consents", json=BODY)

    assert response.status_code == 201
    assert response.json()["language"] is None
    with sqlite3.connect(settings.db_path) as connection:
        assert connection.execute("SELECT language FROM consents").fetchall() == [(None,)]


def test_new_consent_version_stores_its_own_language(bare_client, settings):
    bare_client.post("/api/consents", json={**BODY, "language": "pl"})
    response = bare_client.post(
        "/api/consents", json={**BODY, "consent_version": "2", "language": "en"}
    )

    assert response.status_code == 201
    with sqlite3.connect(settings.db_path) as connection:
        rows = connection.execute(
            "SELECT consent_version, language FROM consents ORDER BY consent_version"
        ).fetchall()
    assert rows == [("1", "pl"), ("2", "en")]


def test_repeated_acceptance_keeps_the_first_language(bare_client):
    bare_client.post("/api/consents", json={**BODY, "language": "pl"})

    response = bare_client.post("/api/consents", json={**BODY, "language": "en"})

    assert response.status_code == 200
    assert response.json()["language"] == "pl"
