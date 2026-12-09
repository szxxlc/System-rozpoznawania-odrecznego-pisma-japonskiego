# ruff: noqa: F811, F401
# The `api` and `review_settings` fixtures are reused from test_review (imported by name).
import copy
import io
import json
import sqlite3
import uuid
import zipfile

import pytest
from conftest import consent_body
from kana_ml.export import export, writer_code
from kana_ml.samples import load_samples
from test_predict_feedback import A_ID, CLASSES, O_ID
from test_review import REJECT, api, auth, decision, post_decision, review_settings

PREVIEW = "/api/review/exports/preview"
EXPORTS = "/api/review/exports"
OTHER_WRITER = "22222222-2222-4222-8222-222222222222"
KA_ID = next(c.id for c in CLASSES.classes if c.character == "か")


def store(client, submission, expected=A_ID, *, writer=None, created_at=None, **device) -> str:
    """Store a sample (optionally of another writer / created at another time); return its id."""
    sample = copy.deepcopy(submission)
    sample["sample_id"] = str(uuid.uuid4())
    sample["task"] = {
        **sample["task"],
        "expected_class_id": expected,
        "expected_character": CLASSES.by_id(expected).character,
        "mode": device.get("mode", "collection"),
    }
    sample["device"]["pointer_type"] = device.get("pointer_type", "mouse")
    if writer:
        sample["writer_id"] = writer
        client.post("/api/consents", json=consent_body(sample))
    if created_at:
        sample["created_at"] = created_at
    assert client.post("/api/samples", json=sample).status_code == 201
    return sample["sample_id"]


def verify(client, sample_id, expected=A_ID, **changes):
    response = post_decision(client, sample_id, decision(verified_class_id=expected, **changes))
    assert response.status_code == 200


def preview(client, **body):
    return client.post(PREVIEW, json=body, headers=auth())


def download(client, **body):
    return client.post(EXPORTS, json=body, headers=auth())


def zip_of(response) -> zipfile.ZipFile:
    return zipfile.ZipFile(io.BytesIO(response.content))


def exported_ids(response) -> list[str]:
    lines = zip_of(response).read("samples.jsonl").decode().splitlines()
    return [json.loads(line)["sample_id"] for line in lines]


def history_rows(settings) -> int:
    with sqlite3.connect(settings.db_path) as connection:
        return connection.execute("SELECT COUNT(*) FROM export_events").fetchone()[0]


@pytest.fixture
def seeded(api, submission) -> dict[str, str]:
    """Verified (oldest), verified touch/exercise, rejected, unreviewed, other writer verified."""
    ids = {
        "ok": store(api, submission, A_ID, created_at="2026-11-01T10:00:00Z"),
        "touch": store(
            api,
            submission,
            O_ID,
            pointer_type="touch",
            mode="exercise",
            created_at="2026-11-10T10:00:00Z",
        ),  # fmt: skip
        "rejected": store(api, submission, KA_ID, created_at="2026-11-20T10:00:00Z"),
        "unreviewed": store(api, submission, A_ID, created_at="2026-11-21T10:00:00Z"),
        "other": store(
            api, submission, A_ID, writer=OTHER_WRITER, created_at="2026-11-25T10:00:00Z"
        ),
    }
    verify(api, ids["ok"])
    verify(api, ids["touch"], O_ID)
    assert post_decision(api, ids["rejected"], decision(**REJECT)).status_code == 200
    verify(api, ids["other"])
    return ids


# --- access ---------------------------------------------------------------------------------


def test_panel_is_disabled_without_tokens(client):
    assert client.post(PREVIEW, json={}, headers=auth()).status_code == 404
    assert client.post(EXPORTS, json={}, headers=auth()).status_code == 404
    assert client.get(EXPORTS, headers=auth()).status_code == 404


@pytest.mark.parametrize("headers", [{}, {"Authorization": "Bearer wrong"}])
def test_wrong_or_missing_token_is_unauthorized(api, headers):
    for response in (
        api.post(PREVIEW, json={}, headers=headers),
        api.post(EXPORTS, json={}, headers=headers),
        api.get(EXPORTS, headers=headers),
    ):
        assert response.status_code == 401
        assert response.json() == {"detail": "invalid reviewer token"}


# --- filters --------------------------------------------------------------------------------


def test_default_exports_only_verified_usable_samples(api, seeded):
    verify(api, seeded["unreviewed"], usable_for_training=False)  # verified but not usable

    body = preview(api).json()

    assert (body["samples"], body["writers"], body["classes"]) == (3, 2, 2)
    assert body["training_ready"] is True
    assert body["warnings"] == []
    assert set(exported_ids(download(api))) == {seeded[k] for k in ("ok", "touch", "other")}


def test_status_filters(api, seeded):
    both = preview(api, statuses=["rejected", "unreviewed"]).json()
    assert both["samples"] == 2 and both["training_ready"] is False
    assert set(exported_ids(download(api, statuses=["rejected"]))) == {seeded["rejected"]}

    everything = preview(api, statuses=["all"]).json()
    assert everything["samples"] == 5 and everything["training_ready"] is False
    assert everything["warnings"]


def test_date_range_is_inclusive_by_day(api, seeded):
    response = download(api, statuses=["all"], since="2026-11-10", until="2026-11-20")

    assert set(exported_ids(response)) == {seeded["touch"], seeded["rejected"]}


def test_pointer_and_mode_filters(api, seeded):
    assert exported_ids(download(api, pointers=["touch"])) == [seeded["touch"]]
    assert exported_ids(download(api, modes=["exercise"])) == [seeded["touch"]]
    assert len(exported_ids(download(api, modes=["collection"]))) == 2


def test_writers_filter_normalizes_codes(api, seeded, submission):
    code = writer_code(OTHER_WRITER).upper()
    spaced = f"{code[:4]}-{code[4:8]} {code[8:]}"

    assert exported_ids(download(api, writers=[spaced])) == [seeded["other"]]
    mine = writer_code(submission["writer_id"])
    assert set(exported_ids(download(api, writers=[mine, code]))) == {
        seeded[k] for k in ("ok", "touch", "other")
    }


@pytest.mark.parametrize("code", ["zzzz", "0123456789ab"])
def test_bad_or_unknown_writer_code_is_422(api, seeded, code):
    for send in (preview, download):
        response = send(api, writers=[code])
        assert response.status_code == 422
        assert "writer code" in response.json()["detail"]


def test_invalid_body_is_422(api, seeded):
    assert preview(api, statuses=["bogus"]).status_code == 422
    assert preview(api, include_withdrawn=True).status_code == 422
    assert preview(api, since="yesterday").status_code == 422


def test_withdrawn_writers_are_never_exported(api, seeded):
    api.post("/api/consents/withdraw", json={"writer_id": OTHER_WRITER})

    response = download(api, statuses=["all"])

    assert seeded["other"] not in exported_ids(response)
    assert len(exported_ids(response)) == 4
    assert preview(api, statuses=["all"]).json()["filters"]["include_withdrawn"] is False


# --- empty result and history ---------------------------------------------------------------


def test_empty_result_is_422_and_not_recorded(api, seeded, review_settings):
    for send in (preview, download):
        response = send(api, pointers=["pen"])
        assert response.status_code == 422
        assert response.json() == {"detail": "no samples match the filters"}
    assert history_rows(review_settings) == 0


def test_preview_does_not_record_history(api, seeded, review_settings):
    assert preview(api).status_code == 200
    assert history_rows(review_settings) == 0
    assert api.get(EXPORTS, headers=auth()).json() == []


def test_history_lists_exports_newest_first(api, seeded):
    first = download(api, statuses=["all"])
    second = api.post(EXPORTS, json={"pointers": ["touch"]}, headers=auth("jan"))
    manifest = json.loads(zip_of(first).read("manifest.json"))

    items = api.get(EXPORTS, headers=auth()).json()

    assert [i["reviewer"] for i in items] == ["jan", "anna"]
    assert items[0]["id"] > items[1]["id"]
    assert items[1]["samples"] == 5
    assert items[1]["dataset_version"] == manifest["dataset_version"]
    assert items[1]["sha256"] == manifest["sha256"]
    assert items[1]["filters"] == manifest["filters"]
    assert items[1]["created_at"].endswith("Z")
    assert items[0]["filters"]["pointer_type"] == ["touch"]
    assert items[0]["samples"] == 1
    assert second.status_code == 200


# --- archive --------------------------------------------------------------------------------


def test_zip_matches_the_cli_export_and_loads(api, seeded, review_settings, tmp_path):
    response = download(api, statuses=["verified", "rejected"], modes=["collection"])
    manifest = export(
        review_settings.db_path,
        tmp_path / "cli",
        statuses=("verified", "rejected"),
        modes=("collection",),
    )

    assert response.status_code == 200
    assert response.headers["content-type"] == "application/zip"
    assert response.headers["content-disposition"] == (
        f'attachment; filename="{manifest["dataset_version"]}.zip"'
    )
    archive = zip_of(response)
    assert sorted(archive.namelist()) == ["manifest.json", "samples.jsonl"]
    assert archive.read("samples.jsonl") == (tmp_path / "cli" / "samples.jsonl").read_bytes()
    assert json.loads(archive.read("manifest.json"))["sha256"] == manifest["sha256"]

    archive.extractall(tmp_path / "unzipped")
    loaded = load_samples(tmp_path / "unzipped")
    assert len(loaded.samples) == manifest["counts"]["samples"] and not loaded.rejected


def test_nothing_is_written_to_disk(api, seeded, review_settings):
    before = {p.name for p in review_settings.data_dir.iterdir()}

    download(api)
    preview(api)

    assert {p.name for p in review_settings.data_dir.iterdir()} == before


def test_export_header_is_exposed_to_browsers(api, seeded):
    response = api.post(EXPORTS, json={}, headers={**auth(), "Origin": "http://localhost:5173"})

    assert "content-disposition" in response.headers["access-control-expose-headers"].lower()
