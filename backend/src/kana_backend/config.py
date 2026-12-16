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


def _parse_reviewer_tokens(value: object) -> object:
    """Parse "name:token,name2:token2" into {name: token}. Messages never quote a token."""
    if not isinstance(value, str):
        return value
    tokens: dict[str, str] = {}
    for item in (part.strip() for part in value.split(",") if part.strip()):
        name, separator, token = item.partition(":")
        name, token = name.strip(), token.strip()
        if not separator or not name or not token:
            raise ValueError("each reviewer token must have the form name:token")
        if name in tokens:
            raise ValueError(f"duplicate reviewer name {name!r}")
        if token in tokens.values():
            raise ValueError("reviewer tokens must be unique")
        tokens[name] = token
    return tokens


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="KANA_",
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        hide_input_in_errors=True,  # validation errors must not echo reviewer tokens
    )

    data_dir: Path
    cors_origins: Annotated[list[str], NoDecode, BeforeValidator(_split_csv)] = []
    max_body_bytes: int = Field(default=1_048_576, gt=0)
    # "mock", "fusion" (both models averaged) or trained models separated by commas,
    # main model first: "offline_cnn,online_bilstm".
    predictor: str = "mock"
    # Weight of the offline CNN in the fusion, chosen on the validation split (kana_ml.fusion).
    fusion_weight: float = Field(default=0.5, ge=0.0, le=1.0)
    # Directory with <name>.npz model files (kana_ml.model_bundle) for the trained predictors;
    # kept outside the repository copy, which every deploy replaces.
    model_dir: Path | None = None
    # Built frontend (Vite dist/) served by the API itself; unset = API only.
    frontend_dist: Path | None = None
    # Reviewer name -> secret token; empty disables the review panel API.
    reviewer_tokens: Annotated[
        dict[str, str], NoDecode, BeforeValidator(_parse_reviewer_tokens)
    ] = Field(default={}, repr=False)

    @field_validator("data_dir")
    @classmethod
    def _data_outside_repo(cls, value: Path) -> Path:
        resolved = value.resolve()
        if resolved.is_relative_to(REPO_ROOT):
            raise ValueError(
                f"data_dir must be outside the git repository ({REPO_ROOT}), got {resolved}"
            )
        return resolved

    @field_validator("model_dir")
    @classmethod
    def _models_outside_repo(cls, value: Path | None) -> Path | None:
        if value is None:
            return None
        resolved = value.resolve()
        if resolved.is_relative_to(REPO_ROOT):
            raise ValueError(
                f"model_dir must be outside the git repository ({REPO_ROOT}), got {resolved}"
            )
        return resolved

    @property
    def db_path(self) -> Path:
        return self.data_dir / DB_FILENAME
