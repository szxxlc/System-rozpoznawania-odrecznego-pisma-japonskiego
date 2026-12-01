import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from kana_backend.config import Settings
from kana_backend.main import create_app

EXAMPLES = Path(__file__).resolve().parents[2] / "shared" / "examples"
ORIGIN = "http://localhost:5173"
MAX_BODY_BYTES = 10_000


def load_example(*parts: str) -> dict:
    return json.loads(EXAMPLES.joinpath(*parts).read_text(encoding="utf-8"))


@pytest.fixture
def settings(tmp_path) -> Settings:
    return Settings(
        _env_file=None,
        data_dir=tmp_path,
        cors_origins=[ORIGIN],
        max_body_bytes=MAX_BODY_BYTES,
    )


def consent_body(sample: dict, **changes) -> dict:
    """Body of POST /api/consents accepting the consent version the sample was written under."""
    return {
        "writer_id": sample["writer_id"],
        "consent_version": sample["consent_version"],
        "accepted_at": "2026-05-01T10:00:00Z",
        **changes,
    }


def record_consent(client: TestClient, sample: dict) -> None:
    """Record the consent a sample needs; every sample derived from the example shares it."""
    # 200 when the database already holds it (a second app started on the same database).
    assert client.post("/api/consents", json=consent_body(sample)).status_code in (200, 201)


@pytest.fixture
def submission() -> dict:
    return load_example("submission.json")


@pytest.fixture
def bare_client(settings) -> TestClient:
    """Client of an app with an empty database: no consent recorded."""
    with TestClient(create_app(settings)) as test_client:
        yield test_client


@pytest.fixture
def client(bare_client, submission) -> TestClient:
    """Client whose database already holds the consent of the example submission's writer."""
    record_consent(bare_client, submission)
    return bare_client
