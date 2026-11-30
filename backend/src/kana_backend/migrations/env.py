"""Alembic environment: the database comes from the app settings or from the caller's engine."""

from alembic import context
from sqlalchemy import create_engine

from kana_backend.config import Settings
from kana_backend.db import Base

config = context.config
target_metadata = Base.metadata


def run_migrations() -> None:
    # run_migrations() in db.py passes its engine; the CLI builds one from the settings.
    engine = config.attributes.get("engine") or create_engine(f"sqlite:///{Settings().db_path}")
    with engine.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            render_as_batch=True,  # SQLite cannot alter most things in place
        )
        with context.begin_transaction():
            context.run_migrations()


run_migrations()
