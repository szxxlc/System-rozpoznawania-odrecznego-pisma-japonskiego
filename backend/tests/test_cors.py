from conftest import ORIGIN


def preflight(client, origin):
    return client.options(
        "/api/samples",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Content-Type",
        },
    )


def test_allowed_origin_passes_preflight(client):
    response = preflight(client, ORIGIN)

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == ORIGIN


def test_other_origin_is_rejected(client):
    response = preflight(client, "http://evil.example")

    assert response.status_code == 400
    assert "access-control-allow-origin" not in response.headers
