import copy
import json
import sqlite3
import uuid

import pytest
from conftest import record_consent
from fastapi.testclient import TestClient
from kana_ml.samples import load_samples
from test_predict_feedback import A_ID, CLASSES, O_ID, StubPredictor, feedback, predict

from kana_backend.main import create_app

TOKENS = {"anna": "token-anna", "jan": "token-jan"}
KA_ID = next(c.id for c in CLASSES.classes if c.character == "か")


def auth(name="anna") -> dict[str, str]:
    return {"Authorization": f"Bearer {TOKENS[name]}"}


def decision(**changes) -> dict:
    return {
        "status": "verified",
        "verified_class_id": A_ID,
        "usable_for_training": True,
        "notes": None,
        **changes,
    }


REJECT = {"status": "rejected", "verified_class_id": None, "usable_for_training": False}
UNREVIEW = {"status": "unreviewed", "verified_class_id": None, "usable_for_training": False}


@pytest.fixture
def review_settings(settings):
    return settings.model_copy(update={"reviewer_tokens": TOKENS})


@pytest.fixture
def api(review_settings, submission):
    """Client of an app whose model always predicts お; the example writer has consented."""
    with TestClient(create_app(review_settings, predictor=StubPredictor(O_ID))) as client:
        record_consent(client, submission)
        yield client


def add_sample(client, submission, expected, *, predicted=False, user_correct=None, **device):
    """Store a sample (expected class, optional prediction and feedback) and return its id."""
    sample = copy.deepcopy(submission)
    sample["sample_id"] = str(uuid.uuid4())
    sample["task"] = {
        **sample["task"],
        "expected_class_id": expected,
        "expected_character": CLASSES.by_id(expected).character,
        "mode": device.get("mode", "collection"),
    }
    sample["device"]["pointer_type"] = device.get("pointer_type", "mouse")
    assert client.post("/api/samples", json=sample).status_code == 201
    if predicted:
        assert predict(client, sample["sample_id"]).status_code == 200
    if user_correct is not None:
        assert feedback(client, sample["sample_id"], user_correct).status_code == 200
    return sample["sample_id"]


@pytest.fixture
def seeded(api, submission) -> dict[str, str]:
    """Four samples, oldest first: changed, agreed, touch/exercise, and no prediction."""
    touch = {"pointer_type": "touch", "mode": "exercise"}
    return {
        "changed": add_sample(api, submission, A_ID, predicted=True, user_correct=True),
        "agreed": add_sample(api, submission, O_ID, predicted=True, user_correct=True),
        "touch": add_sample(api, submission, A_ID, predicted=True, user_correct=False, **touch),
        "bare": add_sample(api, submission, KA_ID),
    }


def listed(client, **params) -> list[str]:
    response = client.get("/api/review/samples", params=params, headers=auth())
    assert response.status_code == 200
    return [item["sample_id"] for item in response.json()["items"]]


def post_decision(client, sample_id, body, who="anna"):
    return client.post(f"/api/review/samples/{sample_id}", json=body, headers=auth(who))


# --- access ---------------------------------------------------------------------------------


def test_panel_is_disabled_without_tokens(client):
    assert client.get("/api/review/samples", headers=auth()).status_code == 404
    assert client.get("/api/review/samples/x", headers=auth()).status_code == 404
    assert post_decision(client, "x", decision()).status_code == 404


@pytest.mark.parametrize(
    "headers",
    [
        {},
        {"Authorization": "Bearer wrong"},
        {"Authorization": "Bearer "},
        {"Authorization": "token-anna"},
        {"Authorization": "Basic token-anna"},
    ],
)
def test_wrong_or_missing_token_is_unauthorized(api, headers):
    for response in (
        api.get("/api/review/samples", headers=headers),
        api.get("/api/review/samples/x", headers=headers),
        api.post("/api/review/samples/x", json=decision(), headers=headers),
    ):
        assert response.status_code == 401
        assert response.json() == {"detail": "invalid reviewer token"}


def test_authorization_header_passes_cors_preflight(api):
    response = api.options(
        "/api/review/samples",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "Authorization",
        },
    )

    assert response.status_code == 200
    assert "authorization" in response.headers["access-control-allow-headers"].lower()


# --- list -----------------------------------------------------------------------------------


def test_list_returns_newest_first_with_item_fields(api, seeded):
    body = api.get("/api/review/samples", headers=auth()).json()

    assert body["total"] == 4
    assert [i["sample_id"] for i in body["items"]] == [
        seeded["bare"],
        seeded["touch"],
        seeded["agreed"],
        seeded["changed"],
    ]
    changed = body["items"][3]
    assert changed == {
        "sample_id": seeded["changed"],
        "received_at": changed["received_at"],
        "expected_class_id": A_ID,
        "expected_character": "あ",
        "mode": "collection",
        "pointer_type": "mouse",
        "predicted_class_id": O_ID,
        "predicted_character": "お",
        "ai_marked_correct": False,
        "user_final_marked_correct": True,
        "status": "unreviewed",
        "verified_class_id": None,
        "usable_for_training": False,
        "reviewer": None,
    }
    assert changed["received_at"].endswith("Z")
    bare = body["items"][0]
    assert bare["predicted_class_id"] is None and bare["ai_marked_correct"] is None


def test_filter_by_expected_and_predicted_class(api, seeded):
    assert listed(api, expected_class_id=O_ID) == [seeded["agreed"]]
    assert listed(api, predicted_class_id=O_ID) == [
        seeded["touch"],
        seeded["agreed"],
        seeded["changed"],
    ]
    assert listed(api, expected_class_id=A_ID, predicted_class_id=O_ID) == [
        seeded["touch"],
        seeded["changed"],
    ]


def test_filter_by_pointer_type_and_mode(api, seeded):
    assert listed(api, pointer_type="touch") == [seeded["touch"]]
    assert listed(api, mode="exercise") == [seeded["touch"]]
    assert len(listed(api, mode="collection")) == 3


def test_filter_user_changed(api, seeded):
    # changed: AI wrong, user says right; touch: AI wrong, user agrees it is wrong.
    assert listed(api, user_changed="true") == [seeded["changed"]]
    assert listed(api, user_changed="false") == [seeded["bare"], seeded["touch"], seeded["agreed"]]


def test_filter_by_status_treats_missing_review_as_unreviewed(api, seeded):
    assert len(listed(api, status="unreviewed")) == 4
    post_decision(api, seeded["changed"], decision())
    post_decision(api, seeded["agreed"], decision(**REJECT))
    post_decision(api, seeded["touch"], decision(**UNREVIEW))

    assert listed(api, status="verified") == [seeded["changed"]]
    assert listed(api, status="rejected") == [seeded["agreed"]]
    assert listed(api, status="unreviewed") == [seeded["bare"], seeded["touch"]]


def test_pagination_reports_total(api, seeded):
    first = api.get("/api/review/samples", params={"limit": 3}, headers=auth()).json()
    rest = api.get("/api/review/samples", params={"limit": 3, "offset": 3}, headers=auth()).json()

    assert first["total"] == rest["total"] == 4
    assert [i["sample_id"] for i in first["items"] + rest["items"]] == listed(api)
    assert len(rest["items"]) == 1


@pytest.mark.parametrize(
    "params", [{"limit": 0}, {"limit": 201}, {"offset": -1}, {"status": "maybe"}]
)
def test_invalid_list_parameters_are_unprocessable(api, params):
    response = api.get("/api/review/samples", params=params, headers=auth())

    assert response.status_code == 422
    assert isinstance(response.json()["detail"], list)


# --- detail and decisions -------------------------------------------------------------------


def test_detail_has_the_full_record_and_empty_history(api, seeded):
    response = api.get(f"/api/review/samples/{seeded['changed']}", headers=auth())

    body = response.json()
    assert response.status_code == 200
    assert body["sample_id"] == seeded["changed"]
    assert len(body["strokes"]) >= 1
    assert body["inference"]["predicted_class_id"] == O_ID
    assert body["feedback"]["user_final_marked_correct"] is True
    assert "review" not in body
    assert body["received_at"].endswith("Z")
    assert body["history"] == []


def test_unknown_sample_is_not_found(api):
    response = api.get("/api/review/samples/missing", headers=auth())

    assert response.status_code == 404
    assert response.json() == {"detail": "sample not found"}
    assert post_decision(api, "missing", decision()).status_code == 404


def test_verified_as_a_different_class_than_expected(api, seeded):
    sample_id = seeded["agreed"]  # expected お
    response = post_decision(api, sample_id, decision(verified_class_id=KA_ID, notes="か"))

    review = response.json()
    assert response.status_code == 200
    assert review["status"] == "verified"
    assert review["verified_class_id"] == KA_ID
    assert review["reviewer"] == "anna"
    assert review["reviewed_at"].endswith("Z")
    assert review["notes"] == "か"
    detail = api.get(f"/api/review/samples/{sample_id}", headers=auth()).json()
    assert detail["review"] == review
    assert detail["task"]["expected_class_id"] == O_ID  # what was asked stays what was asked
    items = api.get("/api/review/samples", headers=auth()).json()["items"]
    item = next(i for i in items if i["sample_id"] == sample_id)
    assert item["status"] == "verified" and item["verified_class_id"] == KA_ID
    assert item["usable_for_training"] is True and item["reviewer"] == "anna"


@pytest.mark.parametrize(
    "body",
    [
        decision(**{**REJECT, "usable_for_training": True}),
        decision(verified_class_id=None),
        decision(verified_class_id=92),
        decision(**{**UNREVIEW, "usable_for_training": True}),
    ],
    ids=["rejected-usable", "verified-without-class", "unknown-class", "unreviewed-usable"],
)
def test_invalid_decisions_are_unprocessable_and_not_stored(api, seeded, body):
    sample_id = seeded["changed"]

    response = post_decision(api, sample_id, body)

    assert response.status_code == 422
    detail = response.json()["detail"]
    assert isinstance(detail, list) and detail and all(isinstance(d, str) for d in detail)
    stored = api.get(f"/api/review/samples/{sample_id}", headers=auth()).json()
    assert "review" not in stored and stored["history"] == []


@pytest.mark.parametrize(
    "body",
    [
        {**decision(), "reviewer": "someone"},
        {**decision(), "status": "great"},
        {**decision(), "notes": "x" * 1001},
        {"status": "verified"},
    ],
)
def test_malformed_decision_body_is_unprocessable(api, seeded, body):
    response = post_decision(api, seeded["changed"], body)

    assert response.status_code == 422
    assert isinstance(response.json()["detail"], list)


def test_every_decision_overwrites_review_and_appends_history(api, seeded):
    sample_id = seeded["changed"]
    post_decision(api, sample_id, decision(), "anna")
    post_decision(api, sample_id, decision(**REJECT), "jan")
    post_decision(api, sample_id, decision(verified_class_id=KA_ID, notes="again"), "jan")

    detail = api.get(f"/api/review/samples/{sample_id}", headers=auth()).json()

    assert detail["review"]["status"] == "verified"
    assert detail["review"]["verified_class_id"] == KA_ID
    assert detail["review"]["reviewer"] == "jan"
    history = detail["history"]
    assert [(h["reviewer"], h["review"]["status"]) for h in history] == [
        ("anna", "verified"),
        ("jan", "rejected"),
        ("jan", "verified"),
    ]
    assert all(h["created_at"].endswith("Z") for h in history)
    assert history[-1]["review"] == detail["review"]


def test_reviews_never_change_submission_inference_or_feedback(api, seeded, settings):
    def snapshot():
        with sqlite3.connect(settings.db_path) as connection:
            return connection.execute(
                "SELECT submission, inference, feedback FROM samples ORDER BY sample_id"
            ).fetchall()

    before = snapshot()
    for sample_id in seeded.values():
        post_decision(api, sample_id, decision())

    assert snapshot() == before


def test_ml_loader_reads_the_reviewed_database(api, seeded, settings):
    post_decision(api, seeded["agreed"], decision(verified_class_id=KA_ID))

    result = load_samples(settings.db_path)

    assert result.rejected == []
    reviewed = [s for s in result.samples if "review" in s]
    assert [s["sample_id"] for s in reviewed] == [seeded["agreed"]]
    assert reviewed[0]["review"]["verified_class_id"] == KA_ID


def test_review_events_are_stored_as_json(api, seeded, settings):
    post_decision(api, seeded["changed"], decision())

    with sqlite3.connect(settings.db_path) as connection:
        ((sample_id, reviewer, review),) = connection.execute(
            "SELECT sample_id, reviewer, review FROM review_events"
        ).fetchall()
    assert (sample_id, reviewer) == (seeded["changed"], "anna")
    assert json.loads(review)["reviewer"] == "anna"


# --- quick review queue ---------------------------------------------------------------------

OTHER_WRITER = "ffffffff-ffff-4fff-8fff-ffffffffffff"


def add_other_writer_sample(client, submission, expected):
    """Store a sample of a second, consented writer and return its id."""
    other = {**submission, "writer_id": OTHER_WRITER}
    record_consent(client, other)
    sample = copy.deepcopy(submission)
    sample.update(sample_id=str(uuid.uuid4()), writer_id=OTHER_WRITER)
    sample["task"] = {
        **sample["task"],
        "expected_class_id": expected,
        "expected_character": CLASSES.by_id(expected).character,
    }
    assert client.post("/api/samples", json=sample).status_code == 201
    return sample["sample_id"]


def groups(client, **params):
    response = client.get("/api/review/queue/groups", params=params, headers=auth())
    assert response.status_code == 200
    return response.json()


def test_sort_by_class_groups_kana_then_oldest_first(api, seeded):
    # seeded: changed(あ), agreed(お), touch(あ), bare(か); oldest first inside a class.
    assert listed(api, sort="class") == [
        seeded["changed"],
        seeded["touch"],
        seeded["agreed"],
        seeded["bare"],
    ]
    assert listed(api, sort="class", limit=2, offset=1) == [seeded["touch"], seeded["agreed"]]
    assert listed(api)[0] == seeded["bare"]  # default order unchanged


def test_invalid_sort_is_unprocessable(api):
    assert api.get("/api/review/samples", params={"sort": "x"}, headers=auth()).status_code == 422


def test_writer_filter_normalizes_the_code(api, seeded, submission):
    other = add_other_writer_sample(api, submission, A_ID)
    code = OTHER_WRITER.replace("-", "")[:12]

    assert listed(api, writer=code) == [other]
    assert listed(api, writer=code.upper()) == [other]
    assert listed(api, writer=f"{code[:4]}-{code[4:8]} {code[8:]}") == [other]
    mine = listed(api, writer=submission["writer_id"].replace("-", "")[:12])
    assert sorted(mine) == sorted(seeded.values())


@pytest.mark.parametrize("code", ["000000000000", "xyz", "", "ffff"])
def test_unknown_or_malformed_writer_code_is_unprocessable(api, seeded, code):
    for url in ("/api/review/samples", "/api/review/queue/groups"):
        response = api.get(url, params={"writer": code}, headers=auth())

        assert response.status_code == 422
        assert isinstance(response.json()["detail"], str)


def test_groups_count_unreviewed_samples_in_class_order(api, seeded):
    assert groups(api) == {
        "groups": [
            {"expected_class_id": A_ID, "count": 2},
            {"expected_class_id": O_ID, "count": 1},
            {"expected_class_id": KA_ID, "count": 1},
        ],
        "total": 4,
    }


def test_groups_follow_the_filters_and_status(api, seeded, submission):
    other = add_other_writer_sample(api, submission, KA_ID)
    post_decision(api, seeded["changed"], decision())

    assert groups(api)["total"] == 4  # one verified sample is out of the queue
    assert groups(api, status="verified")["groups"] == [{"expected_class_id": A_ID, "count": 1}]
    assert groups(api, mode="exercise")["groups"] == [{"expected_class_id": A_ID, "count": 1}]
    assert groups(api, pointer_type="touch")["total"] == 1
    code = OTHER_WRITER.replace("-", "")[:12]
    assert groups(api, writer=code) == {
        "groups": [{"expected_class_id": KA_ID, "count": 1}],
        "total": 1,
    }
    assert listed(api, writer=code) == [other]
    assert groups(api, mode="exercise", writer=code) == {"groups": [], "total": 0}


def test_groups_need_a_reviewer_token(api, client):
    assert client.get("/api/review/queue/groups", headers=auth()).status_code == 404
    for headers in ({}, {"Authorization": "Bearer wrong"}):
        response = api.get("/api/review/queue/groups", headers=headers)
        assert response.status_code == 401


def test_undo_restores_the_sample_to_the_queue_and_keeps_history(api, seeded):
    sample_id = seeded["changed"]
    post_decision(api, sample_id, decision())
    assert sample_id not in listed(api, status="unreviewed")

    undo = {**UNREVIEW, "notes": None}
    response = post_decision(api, sample_id, undo)

    assert response.status_code == 200
    assert response.json()["status"] == "unreviewed"
    assert sample_id in listed(api, status="unreviewed", sort="class")
    assert groups(api)["total"] == 4
    history = api.get(f"/api/review/samples/{sample_id}", headers=auth()).json()["history"]
    assert [h["review"]["status"] for h in history] == ["verified", "unreviewed"]
