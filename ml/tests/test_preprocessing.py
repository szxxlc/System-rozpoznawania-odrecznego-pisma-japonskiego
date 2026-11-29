import copy
import json
from pathlib import Path

import numpy as np
import pytest

from kana_ml.preprocessing import FEATURES, OnlineConfig, build_online_dataset, sample_to_sequence

REPO = Path(__file__).resolve().parents[2]
SAMPLE = json.loads((REPO / "shared" / "examples" / "submission.json").read_text(encoding="utf-8"))
RAW = OnlineConfig(resample_step=None)


def shifted(dx: float, dy: float, scale: float = 1.0) -> dict:
    s = copy.deepcopy(SAMPLE)
    for stroke in s["strokes"]:
        for p in stroke["points"]:
            p["x"], p["y"] = p["x"] * scale + dx, p["y"] * scale + dy
    return s


def test_raw_sequence_keeps_every_point_and_stroke_boundaries():
    seq = sample_to_sequence(SAMPLE, RAW)
    assert seq.shape == (11, len(FEATURES))
    col = {f: i for i, f in enumerate(FEATURES)}
    assert seq[:, col["pen_start"]].tolist() == [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0]
    assert seq[:, col["pen_end"]].tolist() == [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
    # the pen-up gap between strokes (380 ms) shows up in dt at the second stroke start
    assert seq[6, col["dt"]] == pytest.approx(0.38)


def test_normalization_removes_position_and_scale():
    a = sample_to_sequence(SAMPLE, RAW)
    b = sample_to_sequence(shifted(500, -40, scale=2.5), RAW)
    np.testing.assert_allclose(a, b, atol=1e-5)
    xy = a[:, :2]
    assert xy.min() >= -0.5 - 1e-6 and xy.max() <= 0.5 + 1e-6


def test_preprocessing_is_deterministic():
    for config in (OnlineConfig(), OnlineConfig(stroke_order="shuffled", stroke_direction="random")):
        np.testing.assert_array_equal(sample_to_sequence(SAMPLE, config), sample_to_sequence(SAMPLE, config))


def test_resampling_stays_within_strokes():
    seq = sample_to_sequence(SAMPLE, OnlineConfig(features=("x", "y", "pen_start")))
    assert seq[:, 2].sum() == 2               # still exactly two stroke starts
    steps = np.linalg.norm(np.diff(seq[:, :2], axis=0), axis=1)
    second_start = int(np.flatnonzero(seq[:, 2])[1])
    within = np.delete(steps, second_start - 1)  # drop the pen-up jump between strokes
    assert within.max() <= 0.02 + 1e-6


def test_feature_switches_change_the_shape():
    seq = sample_to_sequence(SAMPLE, OnlineConfig(features=("x", "y")))
    assert seq.shape[1] == 2
    with pytest.raises(ValueError):
        OnlineConfig(features=("x", "speed"))


def test_padding_is_marked_by_mask_not_by_zeros():
    X, mask = build_online_dataset([SAMPLE, SAMPLE], OnlineConfig(resample_step=None, max_len=16))
    assert X.shape == (2, 16, len(FEATURES))
    assert mask.sum(axis=1).tolist() == [11, 11]
    assert not X[:, 11:].any()
    # a real point may contain zeros (dx = dy = dt = 0 at the first point) and is still unmasked
    assert mask[0, 0] and X[0, 0, FEATURES.index("dx")] == 0


def test_long_sequences_are_subsampled_to_max_len():
    X, mask = build_online_dataset([SAMPLE], OnlineConfig(resample_step=0.005, max_len=32))
    assert mask[0].all()


def test_fingerprint_changes_with_config():
    assert OnlineConfig().fingerprint != OnlineConfig(features=("x", "y")).fingerprint
    assert OnlineConfig().fingerprint.startswith("online-v1-")
