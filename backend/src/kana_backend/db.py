"""SQLite storage: one row per submitted sample (full document kept as JSON) and per consent."""

from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from alembic import command
from alembic.config import Config
from sqlalchemy import (
    JSON,
    DateTime,
    Engine,
    ForeignKey,
    String,
    UniqueConstraint,
    create_engine,
    event,
    inspect,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker


def _utcnow() -> datetime:
    return datetime.now(UTC)


def iso_utc(moment: datetime) -> str:
    """SQLite returns naive datetimes; everything is stored in UTC."""
    return moment.replace(tzinfo=UTC).isoformat().replace("+00:00", "Z")


class Base(DeclarativeBase):
    pass


class Sample(Base):
    __tablename__ = "samples"

    sample_id: Mapped[str] = mapped_column(primary_key=True)
    writer_id: Mapped[str] = mapped_column(index=True)
    session_id: Mapped[str] = mapped_column(index=True)
    expected_class_id: Mapped[int] = mapped_column(index=True)
    mode: Mapped[str]
    pointer_type: Mapped[str]
    client_created_at: Mapped[str]
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    submission: Mapped[dict[str, Any]] = mapped_column(JSON)
    # Schema sections filled in by the server after submission. inference and feedback are
    # written once; review is overwritten by each decision (history: review_events).
    inference: Mapped[dict[str, Any] | None] = mapped_column(JSON(none_as_null=True), default=None)
    feedback: Mapped[dict[str, Any] | None] = mapped_column(JSON(none_as_null=True), default=None)
    review: Mapped[dict[str, Any] | None] = mapped_column(JSON(none_as_null=True), default=None)


class ReviewEvent(Base):
    """Append-only log of review decisions: rows are never updated or deleted."""

    __tablename__ = "review_events"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    sample_id: Mapped[str] = mapped_column(ForeignKey("samples.sample_id"), index=True)
    reviewer: Mapped[str]
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    review: Mapped[dict[str, Any]] = mapped_column(JSON)


class ExportEvent(Base):
    """Append-only history of dataset exports (who, when, which filters, what came out)."""

    __tablename__ = "export_events"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    reviewer: Mapped[str]
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    filters: Mapped[dict[str, Any]] = mapped_column(JSON)
    sample_count: Mapped[int]
    dataset_version: Mapped[str]
    sha256: Mapped[str]


class Consent(Base):
    """Proof of consent: one row per writer and version, changed only by withdrawal."""

    __tablename__ = "consents"
    __table_args__ = (
        UniqueConstraint("writer_id", "consent_version", name="uq_consents_writer_version"),
    )

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    writer_id: Mapped[str] = mapped_column(index=True)
    consent_version: Mapped[str]
    accepted_at: Mapped[str]  # client time, exactly as sent
    language: Mapped[str | None] = mapped_column(String(2), default=None)  # consent text language
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    withdrawn_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)


def create_db_engine(db_path: Path) -> Engine:
    engine = create_engine(f"sqlite:///{db_path}", connect_args={"check_same_thread": False})

    @event.listens_for(engine, "connect")
    def _set_pragmas(dbapi_connection, _record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    return engine


def create_session_factory(engine: Engine) -> sessionmaker:
    return sessionmaker(engine, expire_on_commit=False)


MIGRATIONS_DIR = Path(__file__).parent / "migrations"


def run_migrations(engine: Engine) -> None:
    """Bring the database to the latest schema revision (a no-op when it is current)."""
    tables = set(inspect(engine).get_table_names())
    if tables and "alembic_version" not in tables:
        raise RuntimeError(
            f"The database {engine.url.database} predates migrations (it has tables but no "
            "alembic_version). Delete the development database file (and its -wal/-shm files) "
            "so it is created again."
        )
    config = Config()
    config.set_main_option("script_location", str(MIGRATIONS_DIR))
    config.attributes["engine"] = engine
    command.upgrade(config, "head")
