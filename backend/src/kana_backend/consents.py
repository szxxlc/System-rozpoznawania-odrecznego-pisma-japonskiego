"""Server-side record of consent (GDPR proof): acceptance and withdrawal.

The endpoints are unauthenticated: `writer_id` is the participant's random UUID. Withdrawal is
final for a writer_id: a withdrawn consent is never reactivated, and the app issues a new
writer_id for the next acceptance. Samples need a recorded, non-withdrawn consent (samples.py).
"""

from datetime import UTC, datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, TypeAdapter, field_validator
from sample_validation import load_schema
from sqlalchemy import select, update
from sqlalchemy.dialects.sqlite import insert

from kana_backend.db import Consent, iso_utc

router = APIRouter(prefix="/api/consents")

# Same writer_id format as in the sample schema.
UUID_PATTERN = load_schema()["$defs"]["uuid"]["pattern"]
WriterId = Annotated[str, Field(pattern=UUID_PATTERN)]
_aware_datetime = TypeAdapter(AwareDatetime)

# Language of the consent text the participant accepted (proof of which text they read).
ConsentLanguage = Literal["pl", "en"]


class ConsentRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    writer_id: WriterId
    consent_version: Annotated[str, Field(min_length=1, max_length=32)]
    accepted_at: Annotated[str, Field(max_length=64)]
    language: ConsentLanguage | None = None  # optional: older clients do not send it

    @field_validator("accepted_at")
    @classmethod
    def _has_timezone(cls, value: str) -> str:
        _aware_datetime.validate_python(
            value
        )  # stored as sent; only checked to be a datetime with a zone
        return value


class WithdrawalRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    writer_id: WriterId


def _record(consent: Consent) -> dict[str, Any]:
    def iso(moment: datetime | None) -> str | None:
        return moment and iso_utc(moment)

    return {
        "writer_id": consent.writer_id,
        "consent_version": consent.consent_version,
        "accepted_at": consent.accepted_at,
        "language": consent.language,
        "received_at": iso(consent.received_at),
        "withdrawn_at": iso(consent.withdrawn_at),
    }


@router.post("")
def record_consent(body: ConsentRequest, request: Request) -> JSONResponse:
    row = body.model_dump()
    statement = (
        insert(Consent)
        .values(**row)
        .on_conflict_do_nothing(index_elements=["writer_id", "consent_version"])
    )
    with request.app.state.session_factory() as session:
        inserted = session.execute(statement).rowcount == 1
        session.commit()
        stored = session.scalars(
            select(Consent).filter_by(
                writer_id=body.writer_id, consent_version=body.consent_version
            )
        ).one()
        if inserted:
            return JSONResponse(_record(stored), status_code=201)
        if stored.withdrawn_at is not None:
            return JSONResponse(
                {"detail": "consent was withdrawn for this writer"}, status_code=409
            )
        # First write wins: a repeated acceptance returns the stored record unchanged.
        return JSONResponse(_record(stored))


@router.post("/withdraw")
def withdraw_consent(body: WithdrawalRequest, request: Request) -> JSONResponse:
    statement = (
        update(Consent)
        .where(Consent.writer_id == body.writer_id, Consent.withdrawn_at.is_(None))
        .values(withdrawn_at=datetime.now(UTC))
    )
    with request.app.state.session_factory() as session:
        withdrawn = session.execute(statement).rowcount
        session.commit()
    # Unknown writers get the same answer (0), so the endpoint reveals nothing about them.
    return JSONResponse({"writer_id": body.writer_id, "withdrawn": withdrawn})
