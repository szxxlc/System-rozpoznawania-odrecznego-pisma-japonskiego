import sqlite3

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.migration import MigrationContext
from fastapi.testclient import TestClient
from sqlalchemy import text

from kana_backend.db import MIGRATIONS_DIR, Base, create_db_engine, run_migrations
from kana_backend.main import create_app


def table_columns(db_path) -> dict[str, set[str]]:
    with sqlite3.connect(db_path) as connection:
        tables = [
            name
            for (name,) in connection.execute("SELECT name FROM sqlite_master WHERE type='table'")
        ]
        return {
            table: {row[1] for row in connection.execute(f"PRAGMA table_info({table})")}
            for table in tables
        }


def test_fresh_database_is_migrated_to_head(settings):
    with TestClient(create_app(settings, predictor=object())):
        pass

    columns = table_columns(settings.db_path)
    assert {"inference", "feedback", "review"} <= columns["samples"]
    assert columns["review_events"] == {"id", "sample_id", "reviewer", "created_at", "review"}
    assert columns["consents"] == {
        "id",
        "writer_id",
        "consent_version",
        "accepted_at",
        "received_at",
        "withdrawn_at",
    }
    assert "alembic_version" in columns


def test_second_start_is_a_no_op(settings):
    with TestClient(create_app(settings, predictor=object())):
        pass
    before = table_columns(settings.db_path)

    with TestClient(create_app(settings, predictor=object())):
        pass

    assert table_columns(settings.db_path) == before


def test_database_without_alembic_version_is_refused(settings):
    with sqlite3.connect(settings.db_path) as connection:
        connection.execute("CREATE TABLE samples (sample_id TEXT PRIMARY KEY)")
    connection.close()

    with pytest.raises(RuntimeError, match="predates migrations.*Delete"):
        with TestClient(create_app(settings, predictor=object())):
            pass


def test_migrations_match_the_models(settings):
    engine = create_db_engine(settings.db_path)
    run_migrations(engine)

    with engine.connect() as connection:
        diff = compare_metadata(MigrationContext.configure(connection), Base.metadata)
    engine.dispose()

    assert diff == []


def test_upgrade_from_0002_keeps_existing_samples(settings):
    engine = create_db_engine(settings.db_path)
    config = Config()
    config.set_main_option("script_location", str(MIGRATIONS_DIR))
    config.attributes["engine"] = engine
    command.upgrade(config, "0002")
    with engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO samples (sample_id, writer_id, session_id, expected_class_id, mode, "
                "pointer_type, client_created_at, received_at, submission) VALUES "
                "('s1', 'w1', 'x1', 0, 'collection', 'mouse', 't', '2026-01-01 00:00:00', '{}')"
            )
        )
    engine.dispose()

    run_migrations(create_db_engine(settings.db_path))

    with sqlite3.connect(settings.db_path) as connection:
        assert connection.execute("SELECT sample_id FROM samples").fetchall() == [("s1",)]
        assert connection.execute("SELECT COUNT(*) FROM consents").fetchone() == (0,)
