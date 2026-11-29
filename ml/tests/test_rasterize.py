import copy
import json
from pathlib import Path

import numpy as np
import pytest

from kana_ml.rasterize import OfflineConfig, build_offline_dataset, rasterize, save_png

REPO = Path(__file__).resolve().parents[2]
SAMPLE = json.loads((REPO / "shared" / "examples" / "submission.json").read_text(encoding="utf-8"))


def with_strokes(*strokes: list[tuple[float, float]]) -> dict:
    s = copy.deepcopy(SAMPLE)
    s["strokes"] = [{"points": [{"x": x, "y": y, "t": i * 10.0, "p": None} for i, (x, y) in enumerate(st)]}
                    for st in strokes]
    return s


def transformed(dx: float, dy: float, scale: float) -> dict:
    s = copy.deepcopy(SAMPLE)
    for stroke in s["strokes"]:
        for p in stroke["points"]:
            p["x"], p["y"] = p["x"] * scale + dx, p["y"] * scale + dy
    return s


def test_image_shape_range_and_polarity():
    img = rasterize(SAMPLE)
    assert img.shape == (64, 64) and img.dtype == np.float32
    assert img.min() == 0.0 and img.max() == 1.0      # black background, white strokes
    assert (img > 0).mean() < 0.3                     # mostly background


def test_rasterization_is_deterministic():
    np.testing.assert_array_equal(rasterize(SAMPLE), rasterize(SAMPLE))


def test_position_and_size_on_canvas_do_not_matter():
    np.testing.assert_allclose(rasterize(SAMPLE), rasterize(transformed(70, -30, 0.6)), atol=1e-5)


def test_character_respects_margin():
    img = rasterize(SAMPLE, OfflineConfig(margin=8))
    ink = np.argwhere(img > 0)
    assert ink.min() >= 8 - 2 and ink.max() <= 64 - 8 + 1   # only the line half-width may reach into the margin


def test_constant_line_width_independent_of_pressure_and_time():
    a = with_strokes([(0, 50), (100, 50)], [(50, 0), (50, 100)])
    b = copy.deepcopy(a)
    for stroke in b["strokes"]:
        for p in stroke["points"]:
            p["p"], p["t"] = 0.9, p["t"] * 7
    b["strokes"].reverse()                             # order and direction are invisible offline
    for stroke in b["strokes"]:
        stroke["points"].reverse()
    np.testing.assert_array_equal(rasterize(a), rasterize(b))
    column = rasterize(a)[:, 10]                       # cross-section of the horizontal line
    assert 1.5 <= column.sum() <= 2.5                  # ~2 px of ink


def test_strokes_are_not_connected():
    img = rasterize(with_strokes([(0, 0), (0, 100)], [(100, 0), (100, 100)]))
    assert img[32, 20:44].max() == 0                   # nothing drawn between two separate vertical strokes


def test_single_point_stroke_becomes_a_dot():
    img = rasterize(with_strokes([(0, 0), (100, 100)], [(80, 10)]))
    assert img.sum() > 0
    dot = rasterize(with_strokes([(50, 50)]))           # a lone dot must not crash or divide by zero
    assert dot.max() > 0.5 and (dot > 0).sum() <= 16    # small anti-aliased blob in the centre


def test_batch_shape_and_png(tmp_path):
    batch = build_offline_dataset([SAMPLE, SAMPLE], OfflineConfig(size=32))
    assert batch.shape == (2, 32, 32, 1)
    assert save_png(batch[0], tmp_path / "a.png").stat().st_size > 0


def test_invalid_config_is_rejected():
    with pytest.raises(ValueError):
        OfflineConfig(margin=40)
    assert OfflineConfig().fingerprint.startswith("offline-v1-")
