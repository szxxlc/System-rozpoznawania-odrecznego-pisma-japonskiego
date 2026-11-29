"""Loading handwriting samples for experiments.

Two sources are supported:

* the backend's SQLite database (read-only), useful during data collection,
* a directory of exported JSON records (one sample per ``*.json`` file, or ``*.jsonl``),
  which is the format of dataset exports (task #26).

Every record is validated with the shared contract. Invalid records are not dropped
silently: they are returned in ``LoadResult.rejected`` together with the reasons.
"""
from __future__ import annotations

import json
import sqlite3
from collections.abc import Iterable, Iterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from sample_validation import validate_sample

Record = dict[str, Any]


@dataclass
class LoadResult:
    samples: list[Record] = field(default_factory=list)
    rejected: list[tuple[str, list[str]]] = field(default_factory=list)

    def summary(self) -> str:
        return f"{len(self.samples)} valid samples, {len(self.rejected)} rejected"


def load_samples(source: str | Path) -> LoadResult:
    """Load and validate samples from a SQLite database file or a directory / JSON(L) file."""
    path = Path(source)
    if path.is_dir():
        records = _iter_json_dir(path)
    elif path.suffix in {".sqlite", ".sqlite3", ".db"}:
        records = _iter_sqlite(path)
    elif path.suffix == ".jsonl":
        records = _iter_jsonl(path)
    elif path.suffix == ".json":
        records = iter([json.loads(path.read_text(encoding="utf-8"))])
    else:
        raise ValueError(f"Unsupported sample source: {path}")
    return validate_records(records)


def validate_records(records: Iterable[Record]) -> LoadResult:
    result = LoadResult()
    seen: set[str] = set()
    for record in records:
        sample_id = str(record.get("sample_id", "<missing sample_id>"))
        errors = validate_sample(record)
        if sample_id in seen:
            errors = [*errors, "duplicate sample_id"]
        seen.add(sample_id)
        if errors:
            result.rejected.append((sample_id, errors))
        else:
            result.samples.append(record)
    return result


def _iter_json_dir(path: Path) -> Iterator[Record]:
    for file in sorted(path.glob("*.json")):
        yield json.loads(file.read_text(encoding="utf-8"))
    for file in sorted(path.glob("*.jsonl")):
        yield from _iter_jsonl(file)


def _iter_jsonl(path: Path) -> Iterator[Record]:
    with path.open(encoding="utf-8") as f:
        for line in f:
            if line.strip():
                yield json.loads(line)


def _iter_sqlite(path: Path) -> Iterator[Record]:
    """Read the backend database without modifying it (opened in read-only mode)."""
    if not path.exists():
        raise FileNotFoundError(path)
    uri = f"file:{path.resolve().as_posix()}?mode=ro"
    with sqlite3.connect(uri, uri=True) as conn:
        columns = {row[1] for row in conn.execute("PRAGMA table_info(samples)")}
        optional = [c for c in ("inference", "feedback", "review") if c in columns]
        query = f"SELECT submission{''.join(', ' + c for c in optional)} FROM samples ORDER BY rowid"
        for row in conn.execute(query):
            record = json.loads(row[0])
            for name, value in zip(optional, row[1:]):
                if value is not None:
                    record[name] = json.loads(value)
            yield record
