"""Writer lookup by participant code and per-writer progress.

Both endpoints are POST on purpose: the participant code and the writer_id never appear in URLs
or access logs. writer_id is effectively a bearer credential and requests cannot be rate-limited
(no client IPs are kept), so the code is the first 12 hex digits of writer_id and only writers with
a live consent can be found; a withdrawn writer looks exactly like an unknown one.
"""

from typing import Annotated

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select

from kana_backend.consents import WriterId
from kana_backend.db import Consent, Sample

router = APIRouter(prefix="/api/writers")

CODE_DIGITS = 12


class LookupRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: Annotated[str, Field(max_length=64)]

    @field_validator("code")
    @classmethod
    def _normalize(cls, value: str) -> str:
        """Case-insensitive, ignores hyphens and spaces; exactly 12 hex digits remain."""
        digits = value.replace("-", "").replace(" ", "").lower()
        if len(digits) != CODE_DIGITS or any(c not in "0123456789abcdef" for c in digits):
            raise ValueError(f"must be {CODE_DIGITS} hex digits (hyphens and spaces are ignored)")
        return digits


class ProgressRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    writer_id: WriterId


def _uuid_prefix(digits: str) -> str:
    """The 12 digits laid onto the UUID format: 8 digits, hyphen, 4 digits."""
    return f"{digits[:8]}-{digits[8:]}"


@router.post("/lookup")
def lookup_writer(body: LookupRequest, request: Request) -> JSONResponse:
    withdrawn = select(Consent.writer_id).where(Consent.withdrawn_at.is_not(None))
    statement = (
        select(Consent.writer_id)
        .where(Consent.writer_id.startswith(_uuid_prefix(body.code)))
        .where(Consent.writer_id.not_in(withdrawn))
        .distinct()
        .limit(2)
    )
    with request.app.state.session_factory() as session:
        found = session.scalars(statement).all()
    if not found:
        # Same answer for an unknown code and a withdrawn writer.
        return JSONResponse({"detail": "code not found"}, status_code=404)
    if len(found) > 1:
        return JSONResponse({"detail": "code is ambiguous"}, status_code=409)
    return JSONResponse({"writer_id": found[0]})


@router.post("/progress")
def writer_progress(body: ProgressRequest, request: Request) -> JSONResponse:
    statement = (
        select(Sample.expected_class_id)
        .where(Sample.writer_id == body.writer_id)
        .distinct()
        .order_by(Sample.expected_class_id)
    )
    with request.app.state.session_factory() as session:
        class_ids = list(session.scalars(statement))
    # Unknown writers get an empty list, so the endpoint reveals nothing about them.
    return JSONResponse({"class_ids": class_ids, "count": len(class_ids)})
