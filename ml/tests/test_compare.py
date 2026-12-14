"""Comparison of evaluated experiments and the one-command pipeline."""
import json

import pytest

from kana_ml.compare import mcnemar_exact


def test_mcnemar_exact():
    assert mcnemar_exact(0, 0) == 1.0
    assert mcnemar_exact(5, 5) == 1.0
    assert mcnemar_exact(10, 0) == pytest.approx(2 / 1024)
    assert mcnemar_exact(0, 10) == mcnemar_exact(10, 0)
    assert 0.05 < mcnemar_exact(7, 2) < 0.2


def test_pipeline_trains_evaluates_and_compares(tmp_path, monkeypatch):
    pytest.importorskip("tensorflow")
    from test_train_offline import RASTER, SMALL
    from test_train_online import FAST, ONLINE, synthetic

    import kana_ml.pipeline as pipeline
    import kana_ml.train_offline as train_offline_mod
    import kana_ml.train_online as train_online_mod
    from kana_ml.training import TrainConfig

    # tiny models and fast settings, the rest exactly as in a real study
    monkeypatch.setitem(train_online_mod.ABLATIONS, "none", ONLINE)
    monkeypatch.setitem(train_online_mod.ABLATIONS, "no-dt",
                        type(ONLINE)(**{**ONLINE.__dict__, "features": tuple(f for f in ONLINE.features if f != "dt")}))
    fast = {k: v for k, v in FAST.__dict__.items() if k not in ("seed", "augment", "max_epochs", "patience", "monitor")}
    monkeypatch.setattr(pipeline, "TrainConfig", lambda **kw: TrainConfig(**{**fast, **kw}))
    original_offline = train_offline_mod.train_offline
    monkeypatch.setattr(train_offline_mod, "train_offline",
                        lambda *a, **kw: original_offline(*a[:5], raster=RASTER, cnn=SMALL, **kw))

    train, val, test = synthetic(10, 1, seed=1), synthetic(4, 2, seed=2), synthetic(4, 3, seed=3)
    from kana_ml.class_set import load_class_set
    chars = load_class_set()
    for s in train + val + test:          # the source is validated: the character must match the class
        s["task"]["expected_character"] = chars.by_id(s["task"]["expected_class_id"]).character
    source = tmp_path / "samples.jsonl"
    source.write_text("\n".join(json.dumps(s) for s in train + val + test), encoding="utf-8")
    settings = {"label_source": "expected", "assign": {val[0]["writer_id"]: "val", test[0]["writer_id"]: "test"},
                "same_person": None, "split_seed": 42, "seeds": [1, 2], "ablations": ["no-dt"], "offline": True,
                "augment": False, "max_epochs": 25, "patience": 10, "monitor": "val_accuracy"}
    study = tmp_path / "study"
    study.mkdir()
    assert pipeline.run_study(str(source), study, settings) == 0

    runs = sorted(p.name for p in (study / "runs").iterdir())
    assert runs == ["offline-cnn-noaug-s1", "offline-cnn-noaug-s2", "online-bilstm-no-dt-noaug-s1",
                    "online-bilstm-no-dt-noaug-s2", "online-bilstm-noaug-s1", "online-bilstm-noaug-s2"]
    comparison = json.loads((study / "comparison" / "comparison.json").read_text(encoding="utf-8"))
    assert len(comparison["variants"]) == 3 and len(comparison["mcnemar"]) == 2
    for name in ("variants.csv", "by_device.csv", "pairs.csv", "mcnemar.csv", "tabela-porownanie.tex",
                 "tabela-urzadzenia.tex", "tabela-mcnemar.tex"):
        assert (study / "comparison" / name).exists(), name

    # resuming keeps finished runs and redoes an interrupted one
    (study / "runs" / "online-bilstm-noaug-s2" / "summary.json").unlink()
    assert pipeline.run_study(str(source), study, settings) == 0
    assert (study / "runs" / "online-bilstm-noaug-s2.failed-1").exists()
    assert (study / "runs" / "online-bilstm-noaug-s2" / "summary.json").exists()


def test_plan_trains_main_pair_first_and_ablations_on_their_own_seeds():
    from kana_ml.pipeline import _plan

    plan = _plan([1, 2, 3], ["no-dt"], offline=True, augment=True, ablation_seeds=[1])
    assert plan == [("online_bilstm", "none", 1), ("offline_cnn", "none", 1),
                    ("online_bilstm", "none", 2), ("offline_cnn", "none", 2),
                    ("online_bilstm", "none", 3), ("offline_cnn", "none", 3),
                    ("online_bilstm", "no-dt", 1)]
    assert _plan([1, 2], ["no-dt"], offline=False, augment=True)[-2:] == [
        ("online_bilstm", "no-dt", 1), ("online_bilstm", "no-dt", 2)]
