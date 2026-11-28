import json
import sys
from pathlib import Path

import pytest

SHARED = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SHARED))

from sample_validation import load_class_set, validate_sample  # noqa: E402

EXAMPLES = SHARED / "examples"


def load(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def test_class_set_has_92_unique_kana_with_consecutive_ids():
    classes = load_class_set()["classes"]
    assert [c["id"] for c in classes] == list(range(92))
    assert len({c["character"] for c in classes}) == 92
    assert sum(c["script"] == "hiragana" for c in classes) == 46
    assert sum(c["script"] == "katakana" for c in classes) == 46
    # hiragana i and katakana i+46 share the same romaji
    for h, k in zip(classes[:46], classes[46:]):
        assert h["romaji"] == k["romaji"]


@pytest.mark.parametrize("name", ["submission.json", "record.json"])
def test_valid_examples_pass(name):
    assert validate_sample(load(EXAMPLES / name)) == []


@pytest.mark.parametrize("path", sorted((EXAMPLES / "invalid").glob("*.json")), ids=lambda p: p.stem)
def test_invalid_examples_fail(path):
    assert validate_sample(load(path)) != []


def test_feedback_does_not_need_to_agree_with_ai():
    # The writer may override the AI result; that is valid and keeps the prediction intact.
    record = load(EXAMPLES / "record.json")
    assert record["feedback"]["ai_marked_correct"] is False
    assert record["feedback"]["user_final_marked_correct"] is True
    assert validate_sample(record) == []


def test_inconsistent_ai_marked_correct_is_rejected():
    record = load(EXAMPLES / "record.json")
    record["feedback"]["ai_marked_correct"] = True
    assert validate_sample(record) != []
