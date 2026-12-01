import pytest
from fastapi.testclient import TestClient

from kana_backend.config import Settings
from kana_backend.main import create_app

INDEX = "<!doctype html><title>momo</title>"


@pytest.fixture
def dist(tmp_path):
    root = tmp_path / "dist"
    (root / "assets").mkdir(parents=True)
    (root / "index.html").write_text(INDEX, encoding="utf-8")
    (root / "assets" / "x.js").write_text("console.log(1)", encoding="utf-8")
    (root / "favicon.png").write_bytes(b"png")
    return root


@pytest.fixture
def client(tmp_path, dist):
    settings = Settings(_env_file=None, data_dir=tmp_path / "data", frontend_dist=dist)
    with TestClient(create_app(settings)) as client:
        yield client


@pytest.mark.parametrize("path", ["/", "/write", "/collect", "/review/abc"])
def test_spa_routes_get_index_without_cache(client, path):
    response = client.get(path)
    assert response.status_code == 200
    assert response.text == INDEX
    assert response.headers["cache-control"] == "no-cache"


def test_asset_is_served_and_cached_long(client):
    response = client.get("/assets/x.js")
    assert response.status_code == 200
    assert response.text == "console.log(1)"
    assert "immutable" in response.headers["cache-control"]


def test_other_file_is_served(client):
    assert client.get("/favicon.png").content == b"png"


def test_missing_asset_is_404(client):
    assert client.get("/assets/missing.js").status_code == 404


def test_unknown_api_path_stays_json_404(client):
    response = client.get("/api/nope")
    assert response.status_code == 404
    assert response.json() == {"detail": "Not Found"}


def test_api_still_works(client):
    assert client.get("/api/health").json() == {"status": "ok"}


def test_path_traversal_falls_back_to_index(client, dist):
    (dist.parent / "secret.txt").write_text("secret", encoding="utf-8")
    response = client.get("/%2e%2e/secret.txt")
    assert "secret" not in response.text


def test_no_static_routes_when_unset(tmp_path):
    settings = Settings(_env_file=None, data_dir=tmp_path)
    with TestClient(create_app(settings)) as client:
        assert client.get("/").status_code == 404
        assert client.get("/write").status_code == 404


def test_missing_index_fails_at_startup(tmp_path):
    settings = Settings(_env_file=None, data_dir=tmp_path, frontend_dist=tmp_path / "nodist")
    with pytest.raises(RuntimeError):
        create_app(settings)
