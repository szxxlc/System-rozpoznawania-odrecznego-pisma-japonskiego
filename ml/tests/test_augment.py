import copy
import json
import random
from pathlib import Path

from kana_ml.augment import AugmentConfig, augment_sample

REPO = Path(__file__).resolve().parents[2]
SAMPLE = json.loads((REPO / "shared" / "examples" / "submission.json").read_text(encoding="utf-8"))


def points(sample):
    return [p for s in sample["strokes"] for p in s["points"]]


def test_augmentation_keeps_structure_and_does_not_touch_the_original():
    original = copy.deepcopy(SAMPLE)
    out = augment_sample(SAMPLE, random.Random(1))
    assert SAMPLE == original
    assert [len(s["points"]) for s in out["strokes"]] == [len(s["points"]) for s in SAMPLE["strokes"]]
    assert out["task"] == SAMPLE["task"]
    assert points(out) != points(SAMPLE)


def test_augmentation_is_reproducible_with_the_same_seed():
    assert augment_sample(SAMPLE, random.Random(7)) == augment_sample(SAMPLE, random.Random(7))
    assert augment_sample(SAMPLE, random.Random(7)) != augment_sample(SAMPLE, random.Random(8))


def test_time_stays_non_decreasing_and_distortions_stay_small():
    for seed in range(20):
        out = augment_sample(SAMPLE, random.Random(seed))
        ts = [p["t"] for p in points(out)]
        assert ts == sorted(ts)
        for a, b in zip(points(SAMPLE), points(out)):
            assert abs(a["x"] - b["x"]) < 60 and abs(a["y"] - b["y"]) < 60   # character is ~200 px


def test_zero_config_is_identity_up_to_float_error():
    zero = AugmentConfig(rotation_deg=0, scale=0, shear=0, jitter=0, tempo=0)
    out = augment_sample(SAMPLE, random.Random(3), zero)
    for a, b in zip(points(SAMPLE), points(out)):
        assert abs(a["x"] - b["x"]) < 1e-9 and abs(a["y"] - b["y"]) < 1e-9 and a["t"] == b["t"]
