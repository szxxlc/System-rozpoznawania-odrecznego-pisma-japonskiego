"""SQLite storage: one row per submitted sample, full document kept as JSON."""

from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from alembic import command
from alembic.config import Config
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
