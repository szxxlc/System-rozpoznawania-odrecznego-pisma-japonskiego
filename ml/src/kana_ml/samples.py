"""Loading handwriting samples for experiments.

Two sources are supported:

* the backend's SQLite database (read-only), useful during data collection; a gzipped
  copy (``*.db.gz``, the format of production backups) is unpacked to a temporary file,
* a directory of exported JSON records (one sample per ``*.json`` file, or ``*.jsonl``),
  which is the format of dataset exports (task #26).

Every record is validated with the shared contract. Invalid records are not dropped
silently: they are returned in ``LoadResult.rejected`` together with the reasons.
"""
from __future__ import annotations

import gzip
import json
import shutil
import sqlite3
import tempfile
from collections.abc import Iterable, Iterator
from contextlib import closing, contextmanager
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


SQLITE_SUFFIXES = {".sqlite", ".sqlite3", ".db"}


def is_sqlite_source(path: Path) -> bool:
    return path.suffix in SQLITE_SUFFIXES


def _is_gzipped_sqlite(path: Path) -> bool:
    return path.suffix == ".gz" and Path(path.stem).suffix in SQLITE_SUFFIXES


@contextmanager
def plain_source(source: str | Path) -> Iterator[Path]:
    """Yield a path loadable without decompression: a gzipped SQLite backup is unpacked to a
    temporary file that is removed afterwards; any other source is yielded unchanged."""
    path = Path(source)
    if not _is_gzipped_sqlite(path):
        yield path
        return
    if not path.exists():
        raise FileNotFoundError(path)
    with tempfile.TemporaryDirectory(prefix="kana-ml-") as tmp:
        plain = Path(tmp) / Path(path.stem).name
        with gzip.open(path, "rb") as src, plain.open("wb") as dst:
            shutil.copyfileobj(src, dst)
        yield plain


def _withdrawn(conn: sqlite3.Connection) -> set[str]:
    return {row[0] for row in conn.execute("SELECT DISTINCT writer_id FROM consents WHERE withdrawn_at IS NOT NULL")}


def withdrawn_writers(path: str | Path) -> set[str]:
    """`writer_id`s whose consent was withdrawn (backend `consents` table, opened read-only).

    Only meaningful for a plain SQLite file; withdrawal is final for the writer."""
    with closing(_connect_ro(Path(path))) as conn:
        return _withdrawn(conn)


def load_sqlite_snapshot(path: str | Path) -> tuple[LoadResult, set[str]]:
    """Validated samples and withdrawn writers read in ONE read-only transaction, so both come from
    the same snapshot even while the backend keeps writing (WAL). Plain SQLite file only."""
    with closing(_connect_ro(Path(path))) as conn:
        conn.execute("BEGIN")
        records = list(_iter_sqlite_conn(conn))
        withdrawn = _withdrawn(conn)
    return validate_records(records), withdrawn


def load_samples(source: str | Path) -> LoadResult:
    """Load and validate samples from a SQLite database (plain or gzipped) or a directory / JSON(L) file."""
    with plain_source(source) as path:
        return _load_plain(path)


def _load_plain(path: Path) -> LoadResult:
    if path.is_dir():
        records = _iter_json_dir(path)
    elif is_sqlite_source(path):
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
        if file.name == "manifest.json":   # dataset export manifest (task #26), not a sample
            continue
        yield json.loads(file.read_text(encoding="utf-8"))
    for file in sorted(path.glob("*.jsonl")):
        yield from _iter_jsonl(file)


def _iter_jsonl(path: Path) -> Iterator[Record]:
    with path.open(encoding="utf-8") as f:
        for line in f:
            if line.strip():
                yield json.loads(line)


def _connect_ro(path: Path) -> sqlite3.Connection:
    if not path.exists():
        raise FileNotFoundError(path)
    return sqlite3.connect(f"file:{path.resolve().as_posix()}?mode=ro", uri=True)


def _iter_sqlite(path: Path) -> Iterator[Record]:
    """Read the backend database without modifying it (opened in read-only mode)."""
    with closing(_connect_ro(path)) as conn:
        yield from _iter_sqlite_conn(conn)


def _iter_sqlite_conn(conn: sqlite3.Connection) -> Iterator[Record]:
    columns = {row[1] for row in conn.execute("PRAGMA table_info(samples)")}
    optional = [c for c in ("inference", "feedback", "review") if c in columns]
    query = f"SELECT submission{''.join(', ' + c for c in optional)} FROM samples ORDER BY rowid"
    for row in conn.execute(query):
        record = json.loads(row[0])
        for name, value in zip(optional, row[1:]):
            if value is not None:
                record[name] = json.loads(value)
        yield record
