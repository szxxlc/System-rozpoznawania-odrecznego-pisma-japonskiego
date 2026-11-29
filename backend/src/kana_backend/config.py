"""Application settings read from KANA_* environment variables or a .env file."""

from pathlib import Path
from typing import Annotated

from pydantic import BeforeValidator, Field, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

# backend/src/kana_backend/config.py -> repository root
REPO_ROOT = Path(__file__).resolve().parents[3]

DB_FILENAME = "kana.sqlite3"


def _split_csv(value: object) -> object:
    if isinstance(value, str):
        return [item.strip() for item in value.split(",") if item.strip()]
    return value


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="KANA_",
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    data_dir: Path
    cors_origins: Annotated[list[str], NoDecode, BeforeValidator(_split_csv)] = []
    max_body_bytes: int = Field(default=1_048_576, gt=0)
    predictor: str = "mock"

    @field_validator("data_dir")
    @classmethod
    def _data_outside_repo(cls, value: Path) -> Path:
        resolved = value.resolve()
        if resolved.is_relative_to(REPO_ROOT):
            raise ValueError(
                f"data_dir must be outside the git repository ({REPO_ROOT}), got {resolved}"
            )
        return resolved

    @property
    def db_path(self) -> Path:
        return self.data_dir / DB_FILENAME
