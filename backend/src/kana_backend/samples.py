"""Sample submission endpoint."""

import json

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from sample_validation import validate_sample
from sqlalchemy.dialects.sqlite import insert

from kana_backend.db import Sample

router = APIRouter(prefix="/api")

# Filled in by the server, so a client must not send them (see docs/kontrakt-danych.md).
SERVER_SET_FIELDS = ("inference", "feedback", "review")


def _unprocessable(errors: list[str]) -> JSONResponse:
    return JSONResponse({"detail": errors}, status_code=422)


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
