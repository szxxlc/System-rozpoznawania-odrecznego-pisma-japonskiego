import json

import numpy as np
import pytest

from kana_ml.class_set import load_class_set
from kana_ml.evaluate import _wilson, compute_metrics

CS = load_class_set()


def one_hot(pred: list[int], second: list[int] | None = None) -> np.ndarray:
    """Probabilities with `pred` first and optionally `second` as the runner-up."""
    p = np.full((len(pred), len(CS)), 1e-4)
    for i, c in enumerate(pred):
        p[i, c] = 0.9
        if second is not None:
            p[i, second[i]] = 0.05
    return p


def test_perfect_predictions():
    y = [0, 1, 2, 46, 47]
    m = compute_metrics(y, one_hot(y), CS)
    o = m["overall"]
    assert o["accuracy"] == 1 and o["top5_accuracy"] == 1 and o["macro_f1"] == 1
    assert o["classes_present"] == 5
    assert m["errors"]["count"] == 0
    assert np.trace(np.array(m["confusion"])) == 5


def test_known_errors_give_known_scores():
    y = [0, 0, 1, 1]
    pred = [0, 1, 1, 1]                    # one sample of class 0 taken for class 1
    m = compute_metrics(y, one_hot(pred, second=[1, 0, 0, 0]), CS)
    o = m["overall"]
    assert o["accuracy"] == pytest.approx(0.75)
    assert o["top5_accuracy"] == 1.0       # the true class is the runner-up
    c0, c1 = m["per_class"][0], m["per_class"][1]
    assert (c0["precision"], c0["recall"]) == (1.0, 0.5)
    assert c1["precision"] == pytest.approx(2 / 3) and c1["recall"] == 1.0
    assert o["macro_f1"] == pytest.approx((2 / 3 + 0.8) / 2)   # average over the 2 classes present only
    assert m["confusion"][0][1] == 1
    assert m["errors"]["top_confusions"] == [{"true": "あ", "predicted": "い", "count": 1}]


def test_groups_scripts_and_cross_script_errors():
    y = [0, 46, 46, 1]
    pred = [0, 0, 46, 1]                   # ア taken for あ: an error across scripts
    m = compute_metrics(y, one_hot(pred), CS, groups={"pointer_type": ["pen", "pen", "touch", "touch"]})
    assert m["errors"]["cross_script"] == 1
    assert m["by_group"]["script"]["hiragana"]["accuracy"] == 1.0
    assert m["by_group"]["script"]["katakana"]["accuracy"] == 0.5
    assert m["by_group"]["pointer_type"]["pen"]["n"] == 2
    assert m["by_group"]["pointer_type"]["touch"]["accuracy"] == 1.0


def test_wrong_shapes_are_rejected():
    with pytest.raises(ValueError, match="shape"):
        compute_metrics([0, 1], np.zeros((2, 3)), CS)
    with pytest.raises(ValueError, match="group"):
        compute_metrics([0, 1], one_hot([0, 1]), CS, groups={"writer": ["a"]})


def test_confidence_interval():
    lo, hi = _wilson(50, 100)
    assert lo < 0.5 < hi and hi - lo == pytest.approx(0.19, abs=0.01)
    assert _wilson(0, 10)[0] == 0.0 and _wilson(10, 10)[1] == 1.0


def test_evaluate_experiment_end_to_end(tmp_path):
    pytest.importorskip("tensorflow")
    from test_train_online import FAST, ONLINE, synthetic

    from kana_ml.evaluate import evaluate_experiment
    from kana_ml.split import make_writer_split
    from kana_ml.train_online import train_online

    train, val, test = synthetic(12, 1, seed=1), synthetic(4, 2, seed=2), synthetic(4, 3, seed=3)
    samples = train + val + test
    manifest = make_writer_split(samples, label_source="expected",
                                 assign={val[0]["writer_id"]: "val", test[0]["writer_id"]: "test"})
    exp = tmp_path / "run"
    train_online(train, val, manifest.labels(), exp, FAST, ONLINE)

    result = evaluate_experiment(exp, samples, manifest, "test")
    out = exp / "evaluation-test"
    for name in ("metrics.json", "per_class.csv", "confusion.csv", "predictions.csv"):
        assert (out / name).exists(), name
    assert result["overall"]["n"] == 12 and result["overall"]["accuracy"] > 0.6   # 3 classes, chance 0.33
    assert result["prediction_time"]["median_ms"] > 0
    assert result["model_size"]["parameters"] > 0 and result["model_size"]["file_bytes"] > 0
    assert result["limitations"]["evaluated_writers"] == 1
    assert json.loads((out / "metrics.json").read_text(encoding="utf-8"))["split"] == "test"
    assert len((out / "predictions.csv").read_text(encoding="utf-8").splitlines()) == 13
    with pytest.raises(FileExistsError):                # earlier results are never overwritten
        evaluate_experiment(exp, samples, manifest, "test")
