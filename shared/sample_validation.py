"""Validation of handwriting samples against the shared contract.

Used by the backend (before saving a sample) and by ml/ (before using it).
JSON Schema checks the structure; the checks below cover rules a schema cannot
express (class set consistency, time order, coordinate range).
"""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator, FormatChecker

SHARED_DIR = Path(__file__).resolve().parent
SCHEMA_PATH = SHARED_DIR / "sample.schema.json"
CLASSES_PATH = SHARED_DIR / "classes.json"

# Points may leave the canvas slightly while the pointer is captured; anything
# further than this fraction of the canvas size is treated as broken data.
MAX_OUTSIDE_FRACTION = 0.5


@lru_cache(maxsize=1)
def load_schema() -> dict[str, Any]:
    return json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def load_class_set() -> dict[str, Any]:
    return json.loads(CLASSES_PATH.read_text(encoding="utf-8"))


def _classes_by_id(class_set: dict[str, Any]) -> dict[int, dict[str, Any]]:
    return {c["id"]: c for c in class_set["classes"]}


def schema_errors(sample: dict[str, Any]) -> list[str]:
    validator = Draft202012Validator(load_schema(), format_checker=FormatChecker())
    return [
        f"{'/'.join(map(str, e.absolute_path)) or '<root>'}: {e.message}"
        for e in sorted(validator.iter_errors(sample), key=lambda e: list(map(str, e.absolute_path)))
    ]


def semantic_errors(sample: dict[str, Any], class_set: dict[str, Any] | None = None) -> list[str]:
    """Rules beyond the schema. Assumes the sample already passed schema validation."""
    class_set = class_set or load_class_set()
    classes = _classes_by_id(class_set)
    errors: list[str] = []

    if sample["class_set_version"] != class_set["class_set_version"]:
        errors.append(
            f"class_set_version {sample['class_set_version']!r} != {class_set['class_set_version']!r}"
        )

    task = sample["task"]
    expected = classes.get(task["expected_class_id"])
    if expected is None:
        errors.append(f"task/expected_class_id {task['expected_class_id']} is not in the class set")
    else:
        if expected["character"] != task["expected_character"]:
            errors.append(
                f"task/expected_character {task['expected_character']!r} does not match class "
                f"{task['expected_class_id']} ({expected['character']!r})"
            )
        if not expected["active"]:
            errors.append(f"task/expected_class_id {task['expected_class_id']} is not active")

    errors += _stroke_errors(sample)

    inference = sample.get("inference")
    if inference:
        predicted = classes.get(inference["predicted_class_id"])
        if predicted is None:
            errors.append(f"inference/predicted_class_id {inference['predicted_class_id']} is not in the class set")
        elif predicted["character"] != inference["predicted_character"]:
            errors.append("inference/predicted_character does not match predicted_class_id")
        for item in inference.get("top_k", []):
            if item["class_id"] not in classes:
                errors.append(f"inference/top_k class_id {item['class_id']} is not in the class set")
        for i, other in enumerate(inference.get("other_models", [])):
            where = f"inference/other_models/{i}"
            predicted = classes.get(other["predicted_class_id"])
            if predicted is None:
                errors.append(f"{where}/predicted_class_id {other['predicted_class_id']} is not in the class set")
            elif predicted["character"] != other["predicted_character"]:
                errors.append(f"{where}/predicted_character does not match predicted_class_id")
            for item in other.get("top_k", []):
                if item["class_id"] not in classes:
                    errors.append(f"{where}/top_k class_id {item['class_id']} is not in the class set")

    feedback = sample.get("feedback")
    if feedback:
        if not inference:
            errors.append("feedback is set but inference is missing")
        elif feedback["ai_marked_correct"] != (inference["predicted_class_id"] == task["expected_class_id"]):
            errors.append("feedback/ai_marked_correct is inconsistent with inference and task")

    review = sample.get("review")
    if review and review["verified_class_id"] is not None and review["verified_class_id"] not in classes:
        errors.append(f"review/verified_class_id {review['verified_class_id']} is not in the class set")

    return errors


def _stroke_errors(sample: dict[str, Any]) -> list[str]:
    errors: list[str] = []
    width = sample["canvas"]["width_css_px"]
    height = sample["canvas"]["height_css_px"]
    min_x, max_x = -MAX_OUTSIDE_FRACTION * width, (1 + MAX_OUTSIDE_FRACTION) * width
    min_y, max_y = -MAX_OUTSIDE_FRACTION * height, (1 + MAX_OUTSIDE_FRACTION) * height

    previous_t = 0.0
    for s, stroke in enumerate(sample["strokes"]):
        for i, point in enumerate(stroke["points"]):
            if point["t"] < previous_t:
                errors.append(f"strokes/{s}/points/{i}: time goes backwards ({point['t']} < {previous_t})")
            previous_t = max(previous_t, point["t"])
            if not (min_x <= point["x"] <= max_x and min_y <= point["y"] <= max_y):
                errors.append(f"strokes/{s}/points/{i}: point ({point['x']}, {point['y']}) is far outside the canvas")
    return errors


def validate_sample(sample: dict[str, Any], class_set: dict[str, Any] | None = None) -> list[str]:
    """Return a list of human-readable problems; an empty list means the sample is valid."""
    errors = schema_errors(sample)
    if errors:
        return errors
    return semantic_errors(sample, class_set)
