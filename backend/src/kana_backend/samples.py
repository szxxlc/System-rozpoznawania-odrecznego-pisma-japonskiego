"""Sample submission endpoint."""

import json
import logging
from datetime import UTC, datetime

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, StrictBool
from sample_validation import validate_sample
from sqlalchemy import select, update
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.orm import Session

from kana_backend.db import Consent, Sample

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api")

# Filled in by the server, so a client must not send them (see docs/kontrakt-danych.md).
SERVER_SET_FIELDS = ("inference", "feedback", "review")


def _unprocessable(errors: list[str]) -> JSONResponse:
    return JSONResponse({"detail": errors}, status_code=422)


def _consent_recorded(session: Session, sample: dict) -> bool:
    """True when the writer has a non-withdrawn consent for the sample's consent version."""
    consent = select(Consent.id).where(
        Consent.writer_id == sample["writer_id"],
        Consent.consent_version == sample["consent_version"],
        Consent.withdrawn_at.is_(None),
    )
    return session.scalar(consent) is not None


@router.post("/samples")
async def submit_sample(request: Request) -> JSONResponse:
    try:
        body = await request.json()
    except (json.JSONDecodeError, UnicodeDecodeError):
        return _unprocessable(["request body is not valid JSON"])
    if not isinstance(body, dict):
        return _unprocessable(["request body must be a JSON object"])

    forbidden = [f"'{name}' is set by the server" for name in SERVER_SET_FIELDS if name in body]
    errors = forbidden or validate_sample(body)
    if errors:
        return _unprocessable(errors)

    sample_id = body["sample_id"]
    row = {
        "sample_id": sample_id,
        "writer_id": body["writer_id"],
        "session_id": body["session_id"],
        "expected_class_id": body["task"]["expected_class_id"],
        "mode": body["task"]["mode"],
        "pointer_type": body["device"]["pointer_type"],
        "client_created_at": body["created_at"],
        "submission": body,
    }
    statement = insert(Sample).values(**row).on_conflict_do_nothing(index_elements=["sample_id"])

    with request.app.state.session_factory() as session:
        # Consent is required to store a new sample; resending a stored one stays idempotent.
        if session.get(Sample, sample_id) is None and not _consent_recorded(session, body):
            return JSONResponse({"detail": "consent not recorded"}, status_code=403)
        inserted = session.execute(statement).rowcount == 1
        session.commit()
        if inserted:
            return JSONResponse({"sample_id": sample_id}, status_code=201)
        stored = session.get(Sample, sample_id)
        if stored.submission == body:
            return JSONResponse({"sample_id": sample_id}, status_code=200)
    return JSONResponse(
        {"detail": "sample_id already exists with different content"}, status_code=409
    )


def _not_found() -> JSONResponse:
    return JSONResponse({"detail": "sample not found"}, status_code=404)


def _prediction_failed() -> JSONResponse:
    return JSONResponse({"detail": "prediction failed"}, status_code=503)


# Sync endpoint on purpose: it runs in a threadpool, so a real model cannot block the event loop.
@router.post("/samples/{sample_id}/predict")
def predict_sample(sample_id: str, request: Request) -> JSONResponse:
    with request.app.state.session_factory() as session:
        stored = session.get(Sample, sample_id)
        if stored is None:
            return _not_found()
        if stored.inference is not None:
            return JSONResponse(stored.inference)
        submission = stored.submission

        try:
            inference = request.app.state.predictor.predict(submission).to_inference()
        except Exception:
            logger.exception("prediction failed for sample %s", sample_id)
            return _prediction_failed()
        errors = validate_sample({**submission, "inference": inference})
        if errors:
            logger.error("predictor returned an invalid inference for %s: %s", sample_id, errors)
            return _prediction_failed()

        statement = (
            update(Sample)
            .where(Sample.sample_id == sample_id, Sample.inference.is_(None))
            .values(inference=inference)
        )
        if session.execute(statement).rowcount == 1:
            session.commit()
            return JSONResponse(inference)
        # A concurrent request stored its prediction first; inference is immutable.
        session.rollback()
        session.refresh(stored)
        return JSONResponse(stored.inference)


class FeedbackRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    user_final_marked_correct: StrictBool


def _feedback_conflict() -> JSONResponse:
    return JSONResponse(
        {"detail": "feedback already recorded with a different decision"}, status_code=409
    )


@router.post("/samples/{sample_id}/feedback")
def submit_feedback(sample_id: str, body: FeedbackRequest, request: Request) -> JSONResponse:
    decision = body.user_final_marked_correct
    with request.app.state.session_factory() as session:
        stored = session.get(Sample, sample_id)
        if stored is None:
            return _not_found()
        if stored.inference is None:
            return JSONResponse({"detail": "sample has no prediction yet"}, status_code=409)

        if stored.feedback is None:
            feedback = {
                "ai_marked_correct": stored.inference["predicted_class_id"]
                == stored.expected_class_id,
                "user_final_marked_correct": decision,
                "created_at": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
            }
            record = {**stored.submission, "inference": stored.inference, "feedback": feedback}
            errors = validate_sample(record)
            if errors:
                logger.error("composed feedback is invalid for %s: %s", sample_id, errors)
                return JSONResponse({"detail": "feedback could not be stored"}, status_code=500)
            statement = (
                update(Sample)
                .where(Sample.sample_id == sample_id, Sample.feedback.is_(None))
                .values(feedback=feedback)
            )
            if session.execute(statement).rowcount == 1:
                session.commit()
                return JSONResponse(feedback)
            # A concurrent request recorded its decision first; the first decision wins.
            session.rollback()
            session.refresh(stored)

        if stored.feedback["user_final_marked_correct"] != decision:
            return _feedback_conflict()
        return JSONResponse(stored.feedback)
