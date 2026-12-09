"""Versioned dataset export.

    python -m kana_ml.export <backend.db | backup.db.gz | directory | file.jsonl> --out DIR
        [--status verified,rejected,unreviewed|all] [--since DATE] [--until DATE]
        [--pointer mouse,pen,touch] [--mode collection,exercise] [--writer CODE[,CODE...]]
        [--include-withdrawn] [--force]

Writes ``samples.jsonl`` (one full validated record per line, ordered by creation time, then
sample_id) and ``manifest.json`` (dataset version, filters, counts, distributions, sha256).

By default this is a *training export*: only samples with ``review.status == "verified"`` and
``review.usable_for_training == true``; the training label is ``review.verified_class_id``.
Samples of writers who withdrew consent are excluded (SQLite sources only). ``training_ready`` is
false only when statuses other than the default are selected or withdrawn writers are included;
--pointer, --mode, --writer and --since/--until do NOT change it (intentional: e.g. to export the
train/val/test authors separately). A writer code is the first 12 hex digits of the writer_id.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sqlite3
import sys
from collections import Counter
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from typing import Any, Iterable

from .class_set import load_class_set
from .samples import Record, is_sqlite_source, load_samples, load_sqlite_snapshot, plain_source

EXPORT_VERSION = "export-v1"
STATUSES = ("verified", "rejected", "unreviewed")
POINTERS = ("mouse", "pen", "touch")
MODES = ("collection", "exercise")
WRITER_CODE_LEN = 12
LABEL_FIELD = "review.verified_class_id"


def _parse_time(value: str) -> datetime:
    moment = datetime.fromisoformat(value.replace("Z", "+00:00"))
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)


def _created(record: Record) -> datetime:
    return _parse_time(record["created_at"])


def _status(record: Record) -> str:
    return (record.get("review") or {}).get("status", "unreviewed")


def _split(values: Iterable[str]) -> list[str]:
    return [v.strip() for value in values for v in value.split(",") if v.strip()]


def writer_code(writer_id: str) -> str:
    """Participant code shown in the review panel: first 12 hex digits of the writer_id."""
    return writer_id.replace("-", "").lower()[:WRITER_CODE_LEN]


def _writer_codes(values: Iterable[str] | None, known: set[str]) -> tuple[str, ...] | None:
    """Normalize (case, '-' and spaces ignored) and check writer codes against the writers in the source."""
    codes: set[str] = set()
    for raw in _split(values or []):
        code = raw.replace("-", "").replace(" ", "").lower()
        if not re.fullmatch(rf"[0-9a-f]{{{WRITER_CODE_LEN}}}", code):
            raise ValueError(f"invalid writer code {raw!r}: expected {WRITER_CODE_LEN} hex digits")
        if code not in known:
            raise ValueError(f"unknown writer code: {code}")
        codes.add(code)
    return tuple(sorted(codes)) or None


def _choice_list(values: list[str] | None, allowed: tuple[str, ...], name: str, allow_all: bool = False) -> tuple[str, ...] | None:
    """Repeatable and comma-separated option -> validated tuple (None when not given)."""
    if not values:
        return None
    items = _split(values)
    if allow_all and "all" in items:
        return allowed
    bad = sorted(set(items) - set(allowed))
    if bad:
        raise ValueError(f"unknown {name}: {', '.join(bad)} (allowed: {', '.join(allowed)}{', all' if allow_all else ''})")
    return tuple(a for a in allowed if a in items)


def _since(value: str | None) -> datetime | None:
    return _parse_time(value) if value else None


def _until(value: str | None) -> datetime | None:
    """Exclusive upper bound; a bare date means 'through the end of that day'."""
    if not value:
        return None
    if len(value) == 10:
        return datetime.combine(date.fromisoformat(value) + timedelta(days=1), time.min, timezone.utc)
    return _parse_time(value) + timedelta(microseconds=1)


def select(samples: list[Record], statuses: tuple[str, ...] | None, pointers: tuple[str, ...] | None,
           since: datetime | None, until: datetime | None, withdrawn: set[str] | None,
           modes: tuple[str, ...] | None = None, writers: tuple[str, ...] | None = None) -> tuple[list[Record], Counter[str]]:
    """Apply the filters; returns the kept records and how many were dropped per (first) reason."""
    kept: list[Record] = []
    dropped: Counter[str] = Counter()
    for s in samples:
        review = s.get("review") or {}
        if withdrawn and s["writer_id"] in withdrawn:
            dropped["consent_withdrawn"] += 1
        elif statuses is None and not (review.get("status") == "verified" and review.get("usable_for_training") is True):
            dropped["not_training_ready"] += 1
        elif statuses is not None and _status(s) not in statuses:
            dropped["status"] += 1
        elif pointers and s["device"]["pointer_type"] not in pointers:
            dropped["pointer_type"] += 1
        elif modes and s["task"]["mode"] not in modes:
            dropped["mode"] += 1
        elif writers and writer_code(s["writer_id"]) not in writers:
            dropped["writer"] += 1
        elif (since and _created(s) < since) or (until and _created(s) >= until):
            dropped["date_range"] += 1
        else:
            kept.append(s)
    kept.sort(key=lambda s: (_created(s), s["sample_id"]))
    return kept, dropped


def _utc_iso(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def build_manifest(samples: list[Record], payload: bytes, *, source: Path, now: datetime, filters: dict[str, Any],
                   rejected: list[tuple[str, list[str]]], dropped: Counter[str], consent_filter: str,
                   training_default: bool) -> dict[str, Any]:
    digest = hashlib.sha256(payload).hexdigest()
    class_set = load_class_set().version
    verified = [s["review"]["verified_class_id"] for s in samples if (s.get("review") or {}).get("verified_class_id") is not None]
    warnings = []
    if consent_filter == "unavailable":
        warnings.append("source has no consents table: withdrawn consents could not be filtered")
    if consent_filter == "included_withdrawn":
        warnings.append("samples of writers with withdrawn consent are included")
    if not training_default:
        warnings.append("not the default training filter (verified and usable_for_training)")
    return {
        "export_version": EXPORT_VERSION,
        "dataset_version": f"{class_set.rsplit('-', 1)[0]}-{now:%Y%m%d}-{digest[:8]}",
        "created_at": _utc_iso(now),
        "source": {"name": source.name, "kind": "sqlite" if is_sqlite_source(_plain_name(source)) else "files"},
        "filters": filters,
        "label_field": LABEL_FIELD,
        "class_set_version": class_set,
        "class_set_versions_in_samples": sorted({s["class_set_version"] for s in samples}),
        "schema_versions": sorted({s["schema_version"] for s in samples}),
        "consent_filter": consent_filter,
        "counts": {"samples": len(samples), "writers": len({s["writer_id"] for s in samples}), "classes": len(set(verified))},
        "distributions": {
            "by_verified_class": _counter(verified),
            "by_expected_class": _counter(s["task"]["expected_class_id"] for s in samples),
            "by_pointer_type": _counter(s["device"]["pointer_type"] for s in samples),
            "by_mode": _counter(s["task"]["mode"] for s in samples),
            "by_review_status": _counter(_status(s) for s in samples),
        },
        "excluded": dict(sorted(dropped.items())),
        "rejected": len(rejected),
        "rejected_details": [{"sample_id": sid, "errors": errors} for sid, errors in rejected],
        "sha256": digest,
        "training_ready": training_default,
        "warnings": warnings,
    }


def _plain_name(path: Path) -> Path:
    return Path(path.stem) if path.suffix == ".gz" else path


def _counter(values) -> dict[str, int]:
    return {str(k): v for k, v in sorted(Counter(values).items())}


def build_export(source: Path, *, statuses: tuple[str, ...] | None = None, pointers: tuple[str, ...] | None = None,
                 modes: tuple[str, ...] | None = None, writers: Iterable[str] | None = None,
                 since: str | None = None, until: str | None = None, include_withdrawn: bool = False,
                 now: datetime | None = None) -> tuple[bytes, dict[str, Any]]:
    """Build the export in memory: returns the `samples.jsonl` bytes and the manifest (nothing is written).

    `statuses` / `pointers` / `modes` are validated tuples (see `_choice_list`); `writers` are raw
    participant codes, normalized and checked here. Raises ValueError on bad filters or an empty result."""
    with plain_source(source) as path:
        if is_sqlite_source(path):
            result, withdrawn = load_sqlite_snapshot(path)
            consent_filter = "included_withdrawn" if include_withdrawn else "applied"
            withdrawn = set() if include_withdrawn else withdrawn
        else:
            result, withdrawn, consent_filter = load_samples(path), None, "unavailable"

    codes = _writer_codes(writers, {writer_code(s["writer_id"]) for s in result.samples})
    kept, dropped = select(result.samples, statuses, pointers, _since(since), _until(until), withdrawn, modes, codes)
    if not kept:
        raise ValueError("no samples left after filtering - nothing to export")
    payload = "".join(json.dumps(s, ensure_ascii=False) + "\n" for s in kept).encode("utf-8")
    filters = {"status": list(statuses) if statuses else "training (verified and usable_for_training)",
               "pointer_type": list(pointers) if pointers else "all", "mode": list(modes) if modes else "all",
               "writers": list(codes) if codes else "all", "since": since, "until": until,
               "include_withdrawn": include_withdrawn}
    training_default = statuses is None and not include_withdrawn
    manifest = build_manifest(kept, payload, source=source, now=now or datetime.now(timezone.utc), filters=filters,
                              rejected=result.rejected, dropped=dropped, consent_filter=consent_filter,
                              training_default=training_default)
    return payload, manifest


def export(source: Path, out: Path, *, force: bool = False, **filters: Any) -> dict[str, Any]:
    """Write the export into `out` and return the manifest. Raises on unreadable source / busy `out`.

    `filters` are the keyword arguments of `build_export`."""
    if out.exists() and not out.is_dir():
        raise FileExistsError(f"{out} is not a directory")
    if out.is_dir() and any(out.iterdir()) and not force:
        raise FileExistsError(f"{out} is not empty (use --force to overwrite samples.jsonl and manifest.json)")

    payload, manifest = build_export(source, **filters)
    out.mkdir(parents=True, exist_ok=True)
    (out / "samples.jsonl").write_bytes(payload)   # bytes: the file hash is the same on every OS
    (out / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return manifest


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("source", help="backend SQLite file, gzipped backup (.db.gz), directory of JSON records or .jsonl file")
    parser.add_argument("--out", required=True, help="output directory (must be empty unless --force)")
    parser.add_argument("--status", action="append", help="review status(es): verified, rejected, unreviewed, all "
                        "(repeatable or comma list). Default: training export (verified and usable_for_training)")
    parser.add_argument("--since", help="only samples created on/after this date (YYYY-MM-DD or ISO time, UTC)")
    parser.add_argument("--until", help="only samples created up to this date (inclusive day) or time")
    parser.add_argument("--pointer", action="append", help="pointer type(s): mouse, pen, touch (repeatable or comma list)")
    parser.add_argument("--mode", action="append", help="task mode(s): collection, exercise (repeatable or comma list)")
    parser.add_argument("--writer", action="append", help="participant code(s): first 12 hex digits of writer_id "
                        "(repeatable or comma list; case, '-' and spaces ignored)")
    parser.add_argument("--include-withdrawn", action="store_true", help="keep samples of writers who withdrew consent (not training-ready)")
    parser.add_argument("--force", action="store_true", help="write into a non-empty output directory")
    args = parser.parse_args(argv)

    try:
        statuses = _choice_list(args.status, STATUSES, "status", allow_all=True)
        pointers = _choice_list(args.pointer, POINTERS, "pointer")
        modes = _choice_list(args.mode, MODES, "mode")
        for value in (args.since, args.until):
            if value:
                _parse_time(value)
        manifest = export(Path(args.source), Path(args.out), statuses=statuses, pointers=pointers, modes=modes,
                          writers=args.writer, since=args.since, until=args.until, include_withdrawn=args.include_withdrawn, force=args.force)
    except (OSError, ValueError, sqlite3.Error) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    for item in manifest["rejected_details"]:
        print(f"  REJECTED {item['sample_id']}: {'; '.join(item['errors'])}", file=sys.stderr)
    for warning in manifest["warnings"]:
        print(f"warning: {warning}", file=sys.stderr)
    counts = manifest["counts"]
    print(f"{manifest['dataset_version']}: {counts['samples']} samples, {counts['writers']} writers, "
          f"{manifest['rejected']} rejected, training_ready={manifest['training_ready']} -> {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
