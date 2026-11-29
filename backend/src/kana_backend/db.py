"""SQLite storage: one row per submitted sample, full document kept as JSON."""

from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from sqlalchemy import JSON, DateTime, Engine, create_engine, event, inspect
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker


def _utcnow() -> datetime:
    return datetime.now(UTC)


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
    # Schema sections filled in by the server after submission; each is written once.
    inference: Mapped[dict[str, Any] | None] = mapped_column(JSON(none_as_null=True), default=None)
    feedback: Mapped[dict[str, Any] | None] = mapped_column(JSON(none_as_null=True), default=None)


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


def create_tables(engine: Engine) -> None:
    Base.metadata.create_all(engine)
    _check_schema_is_current(engine)


def _check_schema_is_current(engine: Engine) -> None:
    """create_all never alters existing tables, so refuse to run on an outdated database."""
    inspector = inspect(engine)
    for table in Base.metadata.tables.values():
        existing = {column["name"] for column in inspector.get_columns(table.name)}
        missing = [column.name for column in table.columns if column.name not in existing]
        if missing:
            raise RuntimeError(
                f"Outdated database schema: table '{table.name}' lacks columns "
                f"{', '.join(missing)} (database file: {engine.url.database}). "
                "Delete the development database file or migrate it."
            )
