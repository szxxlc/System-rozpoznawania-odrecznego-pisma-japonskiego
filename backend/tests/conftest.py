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


@pytest.fixture
def client(settings) -> TestClient:
    with TestClient(create_app(settings)) as test_client:
        yield test_client


@pytest.fixture
def submission() -> dict:
    return load_example("submission.json")
