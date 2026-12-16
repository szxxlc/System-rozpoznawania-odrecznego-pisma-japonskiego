"""Choosing the fusion weight on validation data."""
import numpy as np
import pytest

from kana_ml.fusion import choose_weight, fuse, log_loss


def onehot(classes, n=4, confidence=0.9):
    p = np.full((len(classes), n), (1 - confidence) / (n - 1))
    p[np.arange(len(classes)), classes] = confidence
    return p


def test_fuse_is_a_weighted_average():
    a, b = onehot([0, 1]), onehot([2, 3])
    assert np.allclose(fuse(a, b, 1.0), a) and np.allclose(fuse(a, b, 0.0), b)
    assert np.allclose(fuse(a, b, 0.25), 0.25 * a + 0.75 * b)
    with pytest.raises(ValueError):
        fuse(a, b, -0.1)


def test_weight_follows_the_model_that_is_right_on_validation():
    y = np.array([0, 1, 2, 3, 0, 1])
    right, wrong = onehot(y), onehot((y + 1) % 4)
    assert choose_weight(y, right, wrong) == 1.0
    assert choose_weight(y, wrong, right) == 0.0
    assert choose_weight(y, right, right) == 0.5          # a tie goes to the plain average
    assert log_loss(y, right) < log_loss(y, wrong)
