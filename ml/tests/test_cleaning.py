import copy
import json
from pathlib import Path

import numpy as np

from kana_ml.cleaning import drop_short_strokes, stroke_length
from kana_ml.preprocessing import OnlineConfig, sample_to_sequence
from kana_ml.rasterize import OfflineConfig, rasterize

REPO = Path(__file__).resolve().parents[2]
SAMPLE = json.loads((REPO / "shared" / "examples" / "submission.json").read_text(encoding="utf-8"))


def with_bounces(sample: dict, n: int = 3) -> dict:
    """The sample preceded by `n` pen bounces at the start of its first stroke (1-2 points, < 1 px)."""
    s = copy.deepcopy(sample)
    first = s["strokes"][0]["points"][0]
    bounces = [{"points": [{**first, "t": first["t"] - 50 + i}, {**first, "x": first["x"] + 0.3, "t": first["t"] - 49 + i}]}
               for i in range(n)]
    s["strokes"] = bounces + s["strokes"]
    return s


def test_stroke_length():
    assert stroke_length({"points": [{"x": 0, "y": 0}]}) == 0
    assert stroke_length({"points": [{"x": 0, "y": 0}, {"x": 3, "y": 4}, {"x": 3, "y": 10}]}) == 11


def test_bounces_are_dropped_and_input_is_untouched():
    noisy = with_bounces(SAMPLE)
    before = copy.deepcopy(noisy)
    clean = drop_short_strokes(noisy)
    assert len(clean["strokes"]) == len(SAMPLE["strokes"])
    assert clean["strokes"] == SAMPLE["strokes"]
    assert noisy == before


def test_threshold_follows_canvas_size():
    s = copy.deepcopy(SAMPLE)
    s["strokes"].append({"points": [{"x": 10, "y": 10, "t": 9000, "p": None}, {"x": 18, "y": 10, "t": 9010, "p": None}]})
    assert len(drop_short_strokes(s)["strokes"]) == len(SAMPLE["strokes"])      # 8 px < 3% of 360 px
    s["canvas"] = {**s["canvas"], "width_css_px": 200, "height_css_px": 200}
    assert len(drop_short_strokes(s)["strokes"]) == len(SAMPLE["strokes"]) + 1  # 8 px >= 3% of 200 px


def test_filter_can_be_disabled():
    noisy = with_bounces(SAMPLE)
    assert drop_short_strokes(noisy, None) is noisy
    assert drop_short_strokes(noisy, 0) is noisy


def test_never_returns_an_empty_sample():
    s = copy.deepcopy(SAMPLE)
    s["strokes"] = [{"points": [{"x": 50, "y": 50, "t": 0, "p": None}]},
                    {"points": [{"x": 60, "y": 60, "t": 10, "p": None}, {"x": 62, "y": 60, "t": 20, "p": None}]}]
    kept = drop_short_strokes(s)["strokes"]
    assert kept == [s["strokes"][1]]                                           # the longest one stays


def test_online_and_offline_ignore_bounces_by_default():
    noisy = with_bounces(SAMPLE)
    np.testing.assert_array_equal(sample_to_sequence(noisy), sample_to_sequence(SAMPLE))
    np.testing.assert_array_equal(rasterize(noisy), rasterize(SAMPLE))
    raw = OnlineConfig(min_stroke_length=None)
    assert len(sample_to_sequence(noisy, raw)) > len(sample_to_sequence(SAMPLE, raw))
    assert OnlineConfig().fingerprint != raw.fingerprint
    assert OfflineConfig().fingerprint != OfflineConfig(min_stroke_length=None).fingerprint
