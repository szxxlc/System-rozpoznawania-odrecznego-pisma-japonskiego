"""Dataset export from the reviewer panel (same auth as the review endpoints).

The export is built in memory by `kana_ml.export.build_export` from a read-only snapshot of the
live database and streamed back as a ZIP; nothing is written to disk. Withdrawn consents are
always excluded (`include_withdrawn` is not exposed). Downloads are recorded in `export_events`.
"""

import io
import json
import zipfile
from datetime import date
from typing import Any, Literal

from fastapi import APIRouter, HTTPException, Request, Response
from kana_ml.export import MODES, POINTERS, STATUSES, _choice_list, build_export
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select

from kana_backend.db import ExportEvent, iso_utc
from kana_backend.review import Reviewer

router = APIRouter(prefix="/api/review/exports")


class ExportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    statuses: list[Literal["verified", "rejected", "unreviewed", "all"]] | None = None
    since: date | None = None
    until: date | None = None  # inclusive day
    pointers: list[Literal["mouse", "pen", "touch"]] | None = None
    modes: list[Literal["collection", "exercise"]] | None = None
    writers: list[str] | None = None


def _build(request: Request, body: ExportRequest) -> tuple[bytes, dict[str, Any]]:
    """Run the shared export; bad filters or an empty result become a readable 422."""
    try:
        return build_export(
            request.app.state.db_path,
            statuses=_choice_list(body.statuses, STATUSES, "status", allow_all=True),
            pointers=_choice_list(body.pointers, POINTERS, "pointer"),
            modes=_choice_list(body.modes, MODES, "mode"),
            writers=body.writers,
            since=body.since.isoformat() if body.since else None,
            until=body.until.isoformat() if body.until else None,
            include_withdrawn=False,
        )
    except ValueError as error:
        message = str(error)
        if message.startswith("no samples left"):
            message = "no samples match the filters"
        raise HTTPException(status_code=422, detail=message) from error


@router.post("/preview")
def preview(body: ExportRequest, _reviewer: Reviewer, request: Request) -> dict[str, Any]:
    _payload, manifest = _build(request, body)
    counts = manifest["counts"]
    return {
        "samples": counts["samples"],
        "writers": counts["writers"],
        "classes": counts["classes"],
        "training_ready": manifest["training_ready"],
        "warnings": manifest["warnings"],
        "filters": manifest["filters"],
    }


@router.post("")
def create_export(body: ExportRequest, reviewer: Reviewer, request: Request) -> Response:
    payload, manifest = _build(request, body)
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as zip_file:
        zip_file.writestr("samples.jsonl", payload)
        manifest_json = json.dumps(manifest, ensure_ascii=False, indent=2) + "\n"
        zip_file.writestr("manifest.json", manifest_json)
    with request.app.state.session_factory() as session:
        session.add(
            ExportEvent(
                reviewer=reviewer,
                filters=manifest["filters"],
                sample_count=manifest["counts"]["samples"],
                dataset_version=manifest["dataset_version"],
                sha256=manifest["sha256"],
            )
        )
        session.commit()
    filename = f"{manifest['dataset_version']}.zip"
    return Response(
        archive.getvalue(),
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("")
def history(_reviewer: Reviewer, request: Request) -> list[dict[str, Any]]:
    with request.app.state.session_factory() as session:
        events = session.scalars(
            select(ExportEvent).order_by(ExportEvent.created_at.desc(), ExportEvent.id.desc())
        )
        return [
            {
                "id": e.id,
                "reviewer": e.reviewer,
                "created_at": iso_utc(e.created_at),
                "filters": e.filters,
                "samples": e.sample_count,
                "dataset_version": e.dataset_version,
                "sha256": e.sha256,
            }
            for e in events
        ]
