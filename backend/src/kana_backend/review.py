"""Reviewer panel API: browse samples and record review decisions.

Every request needs `Authorization: Bearer <token>` with a token from KANA_REVIEWER_TOKENS; the
name paired with the token is the reviewer recorded in `review.reviewer`. Without configured
tokens the endpoints do not exist (404). Review decisions overwrite `samples.review` and append
a row to `review_events`; submission, inference and feedback are never touched.
"""

import hmac
from datetime import UTC, datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from kana_ml.export import _writer_codes, writer_code
from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictInt
from sample_validation import load_class_set, validate_sample
from sqlalchemy import and_, func, not_, or_, select

from kana_backend.db import ReviewEvent, Sample, iso_utc
from kana_backend.writers import _uuid_prefix

router = APIRouter(prefix="/api/review")

Status = Literal["unreviewed", "verified", "rejected"]
MAX_NOTES_LENGTH = 1000


def current_reviewer(
    request: Request, authorization: Annotated[str | None, Header()] = None
) -> str:
    tokens: dict[str, str] = request.app.state.reviewer_tokens
    if not tokens:
        raise HTTPException(status_code=404, detail="not found")
    scheme, _, supplied = (authorization or "").partition(" ")
    reviewer = None
    for name, token in tokens.items():  # compare with every token: no early exit
        if hmac.compare_digest(token.encode(), supplied.strip().encode()):
            reviewer = name
    if reviewer is None or scheme.lower() != "bearer":
        raise HTTPException(status_code=401, detail="invalid reviewer token")
    return reviewer


Reviewer = Annotated[str, Depends(current_reviewer)]


def _character(class_id: int) -> str | None:
    return next((c["character"] for c in load_class_set()["classes"] if c["id"] == class_id), None)


def _record(stored: Sample) -> dict[str, Any]:
    """The sample as a full record of the shared schema (sections that are not set are absent)."""
    sections = {
        "inference": stored.inference,
        "feedback": stored.feedback,
        "review": stored.review,
    }
    return {**stored.submission, **{k: v for k, v in sections.items() if v is not None}}


def _list_item(row: Any) -> dict[str, Any]:
    inference, feedback, review = row.inference, row.feedback, row.review or {}
    return {
        "sample_id": row.sample_id,
        "received_at": iso_utc(row.received_at),
        "expected_class_id": row.expected_class_id,
        "expected_character": _character(row.expected_class_id),
        "mode": row.mode,
        "pointer_type": row.pointer_type,
        "predicted_class_id": inference["predicted_class_id"] if inference else None,
        "predicted_character": inference["predicted_character"] if inference else None,
        "ai_marked_correct": feedback["ai_marked_correct"] if feedback else None,
        "user_final_marked_correct": feedback["user_final_marked_correct"] if feedback else None,
        "status": review.get("status", "unreviewed"),
        "verified_class_id": review.get("verified_class_id"),
        "usable_for_training": review.get("usable_for_training", False),
        "reviewer": review.get("reviewer"),
    }


class SampleFilters:
    """Query filters shared by the sample list and the queue groups (one place builds the SQL)."""

    def __init__(
        self,
        expected_class_id: int | None = None,
        predicted_class_id: int | None = None,
        user_changed: bool | None = None,
        pointer_type: str | None = None,
        mode: str | None = None,
        status: Status | None = None,
        writer: Annotated[str | None, Query(max_length=64)] = None,
    ) -> None:
        self.expected_class_id = expected_class_id
        self.predicted_class_id = predicted_class_id
        self.user_changed = user_changed
        self.pointer_type = pointer_type
        self.mode = mode
        self.status = status
        self.writer = writer

    def conditions(self, session: Any, default_status: Status | None = None) -> list[Any]:
        found = []
        if self.expected_class_id is not None:
            found.append(Sample.expected_class_id == self.expected_class_id)
        if self.predicted_class_id is not None:
            found.append(
                Sample.inference["predicted_class_id"].as_integer() == self.predicted_class_id
            )
        if self.pointer_type is not None:
            found.append(Sample.pointer_type == self.pointer_type)
        if self.mode is not None:
            found.append(Sample.mode == self.mode)
        if self.user_changed is not None:
            changed = and_(
                Sample.feedback.is_not(None),
                Sample.feedback["user_final_marked_correct"].as_boolean()
                != Sample.feedback["ai_marked_correct"].as_boolean(),
            )
            found.append(changed if self.user_changed else not_(changed))
        status = self.status or default_status
        if status == "unreviewed":
            found.append(
                or_(Sample.review.is_(None), Sample.review["status"].as_string() == "unreviewed")
            )
        elif status is not None:
            found.append(Sample.review["status"].as_string() == status)
        if self.writer is not None:
            known = {writer_code(w) for w in session.scalars(select(Sample.writer_id).distinct())}
            try:
                codes = _writer_codes([self.writer], known)
            except ValueError as error:
                raise HTTPException(status_code=422, detail=str(error)) from error
            if not codes:
                raise HTTPException(status_code=422, detail="empty writer code")
            found.append(or_(*(Sample.writer_id.startswith(_uuid_prefix(c)) for c in codes)))
        return found


Filters = Annotated[SampleFilters, Depends()]


@router.get("/samples")
def list_samples(
    _reviewer: Reviewer,
    request: Request,
    filters: Filters,
    sort: Literal["newest", "class"] = "newest",
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, Any]:
    # `class` = kana order (class ids follow shared/classes.json), then oldest first: a stable
    # review queue. The default stays newest first.
    order = (
        (Sample.expected_class_id, Sample.received_at, Sample.sample_id)
        if sort == "class"
        else (Sample.received_at.desc(), Sample.sample_id)
    )
    with request.app.state.session_factory() as session:
        conditions = filters.conditions(session)
        # Only the columns the list needs: the submission with all strokes stays in the database.
        query = (
            select(
                Sample.sample_id,
                Sample.received_at,
                Sample.expected_class_id,
                Sample.mode,
                Sample.pointer_type,
                Sample.inference,
                Sample.feedback,
                Sample.review,
            )
            .where(*conditions)
            .order_by(*order)
            .limit(limit)
            .offset(offset)
        )
        total = session.scalar(select(func.count()).select_from(Sample).where(*conditions))
        items = [_list_item(row) for row in session.execute(query)]
    return {"total": total, "items": items}


@router.get("/queue/groups")
def queue_groups(_reviewer: Reviewer, request: Request, filters: Filters) -> dict[str, Any]:
    """Sample counts per expected class in class order (unreviewed unless `status` is given)."""
    with request.app.state.session_factory() as session:
        conditions = filters.conditions(session, default_status="unreviewed")
        rows = session.execute(
            select(Sample.expected_class_id, func.count())
            .where(*conditions)
            .group_by(Sample.expected_class_id)
            .order_by(Sample.expected_class_id)
        ).all()
    groups = [{"expected_class_id": class_id, "count": count} for class_id, count in rows]
    return {"groups": groups, "total": sum(g["count"] for g in groups)}


def _not_found() -> JSONResponse:
    return JSONResponse({"detail": "sample not found"}, status_code=404)


@router.get("/samples/{sample_id}")
def get_sample(sample_id: str, _reviewer: Reviewer, request: Request) -> JSONResponse:
    with request.app.state.session_factory() as session:
        stored = session.get(Sample, sample_id)
        if stored is None:
            return _not_found()
        events = session.scalars(
            select(ReviewEvent)
            .where(ReviewEvent.sample_id == sample_id)
            .order_by(ReviewEvent.created_at, ReviewEvent.id)
        )
        history = [
            {"reviewer": e.reviewer, "created_at": iso_utc(e.created_at), "review": e.review}
            for e in events
        ]
        body = {**_record(stored), "received_at": iso_utc(stored.received_at), "history": history}
    return JSONResponse(body)


class ReviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Status
    verified_class_id: StrictInt | None
    usable_for_training: StrictBool
    notes: str | None = Field(default=None, max_length=MAX_NOTES_LENGTH)


@router.post("/samples/{sample_id}")
def decide(
    sample_id: str, body: ReviewRequest, reviewer: Reviewer, request: Request
) -> JSONResponse:
    now = datetime.now(UTC)
    review = {
        **body.model_dump(),
        "reviewer": reviewer,
        "reviewed_at": now.isoformat().replace("+00:00", "Z"),
    }
    with request.app.state.session_factory() as session:
        stored = session.get(Sample, sample_id)
        if stored is None:
            return _not_found()
        # The shared contract decides what a valid review is (status rules, known class, ...).
        errors = validate_sample({**_record(stored), "review": review})
        if errors:
            return JSONResponse({"detail": errors}, status_code=422)
        stored.review = review
        session.add(
            ReviewEvent(sample_id=sample_id, reviewer=reviewer, created_at=now, review=review)
        )
        session.commit()
    return JSONResponse(review)
