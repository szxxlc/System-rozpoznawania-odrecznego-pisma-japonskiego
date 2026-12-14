import pytest
from pydantic import ValidationError

from kana_backend.config import REPO_ROOT, Settings


def test_data_dir_inside_repository_is_rejected():
    with pytest.raises(ValidationError, match="outside the git repository"):
        Settings(_env_file=None, data_dir=REPO_ROOT / "data")


def test_data_dir_outside_repository_is_accepted(tmp_path):
    settings = Settings(_env_file=None, data_dir=tmp_path)

    assert settings.db_path == tmp_path.resolve() / "kana.sqlite3"
    assert settings.cors_origins == []
    assert settings.max_body_bytes == 1_048_576


def test_cors_origins_are_parsed_from_comma_separated_env(monkeypatch, tmp_path):
    monkeypatch.setenv("KANA_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("KANA_CORS_ORIGINS", "http://localhost:5173, https://example.com")

    settings = Settings(_env_file=None)

    assert settings.cors_origins == ["http://localhost:5173", "https://example.com"]


def test_unrelated_kana_variables_are_ignored(monkeypatch, tmp_path):
    monkeypatch.setenv("KANA_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("KANA_PREDICTOR", "mock")

    Settings(_env_file=None)


def test_max_body_bytes_must_be_positive(tmp_path):
    with pytest.raises(ValidationError):
        Settings(_env_file=None, data_dir=tmp_path, max_body_bytes=0)


def test_reviewer_tokens_default_to_none(tmp_path):
    assert Settings(_env_file=None, data_dir=tmp_path).reviewer_tokens == {}


def test_reviewer_tokens_are_parsed_from_env(monkeypatch, tmp_path):
    monkeypatch.setenv("KANA_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("KANA_REVIEWER_TOKENS", "anna:tok-a, jan:tok:with:colons")

    settings = Settings(_env_file=None)

    assert settings.reviewer_tokens == {"anna": "tok-a", "jan": "tok:with:colons"}


def test_empty_reviewer_tokens_variable_disables_the_panel(monkeypatch, tmp_path):
    monkeypatch.setenv("KANA_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("KANA_REVIEWER_TOKENS", "")

    assert Settings(_env_file=None).reviewer_tokens == {}


@pytest.mark.parametrize(
    "value", ["notoken", ":tok", "anna:", "anna:a,anna:b", "anna:same,jan:same"]
)
def test_invalid_reviewer_tokens_are_rejected_without_leaking_them(monkeypatch, tmp_path, value):
    monkeypatch.setenv("KANA_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("KANA_REVIEWER_TOKENS", value)

    with pytest.raises(ValidationError) as error:
        Settings(_env_file=None)

    assert "same" not in str(error.value)


def test_model_path_must_be_outside_the_repository(tmp_path):
    from kana_backend.config import REPO_ROOT

    with pytest.raises(ValidationError):
        Settings(_env_file=None, data_dir=tmp_path, model_path=REPO_ROOT / "model.npz")
    assert (
        Settings(_env_file=None, data_dir=tmp_path, model_path=tmp_path / "m.npz").model_path
        == (tmp_path / "m.npz").resolve()
    )
