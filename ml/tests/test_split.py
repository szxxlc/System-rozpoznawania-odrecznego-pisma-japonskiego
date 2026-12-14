import copy
import json
from pathlib import Path

import pytest

from kana_ml.split import Manifest, check_writer_disjoint, make_writer_split

REPO = Path(__file__).resolve().parents[2]
BASE = json.loads((REPO / "shared" / "examples" / "submission.json").read_text(encoding="utf-8"))


def dataset(n_writers: int, per_writer: int = 5, reviewed: bool = False) -> list[dict]:
    samples = []
    for w in range(n_writers):
        for k in range(per_writer):
            s = copy.deepcopy(BASE)
            s["sample_id"] = f"00000000-0000-4000-8000-{w * 100 + k:012d}"
            s["writer_id"] = f"00000000-0000-4000-9000-{w:012d}"
            if reviewed:
                s["review"] = {"status": "verified", "verified_class_id": 46, "usable_for_training": k != 0}
            samples.append(s)
    return samples


@pytest.mark.parametrize("n_writers", [3, 4, 7, 20])
def test_every_writer_is_in_exactly_one_split_and_no_split_is_empty(n_writers):
    m = make_writer_split(dataset(n_writers), label_source="expected")
    check_writer_disjoint(m)
    for split in ("train", "val", "test"):
        assert m.ids(split), split
    assert len(m.rows) == n_writers * 5


def test_split_is_reproducible_and_depends_on_seed():
    a = make_writer_split(dataset(10), label_source="expected", seed=1)
    b = make_writer_split(dataset(10), label_source="expected", seed=1)
    c = make_writer_split(dataset(10), label_source="expected", seed=2)
    assert [r.split for r in a.rows] == [r.split for r in b.rows]
    assert [r.split for r in a.rows] != [r.split for r in c.rows]


def test_shares_roughly_follow_ratios_with_many_writers():
    m = make_writer_split(dataset(40), label_source="expected")
    counts = m.meta["counts"]
    assert counts["train"]["samples"] >= 0.6 * 200
    assert 0.1 * 200 <= counts["test"]["samples"] <= 0.25 * 200


def test_too_few_writers_is_an_error_not_a_silent_result():
    with pytest.raises(ValueError):
        make_writer_split(dataset(2), label_source="expected")


def test_default_uses_only_verified_and_usable_samples():
    with pytest.raises(ValueError):  # nothing reviewed -> no labelled writers
        make_writer_split(dataset(5))
    m = make_writer_split(dataset(5, reviewed=True))
    assert len(m.rows) == 5 * 4                     # k == 0 is not usable for training
    assert m.meta["label_source"] == "verified"
    assert any("skipped" in w for w in m.warnings)


def test_expected_labels_are_flagged_as_preliminary():
    m = make_writer_split(dataset(6), label_source="expected")
    assert any("preliminary" in w for w in m.warnings)


def test_small_splits_produce_warnings():
    m = make_writer_split(dataset(3), label_source="expected")
    assert any("only 1 writer" in w for w in m.warnings)


def mixed_devices(n_mouse: int, n_pen: int) -> list[dict]:
    samples = dataset(n_mouse + n_pen)
    for s in samples:
        writer = int(s["writer_id"][-12:])
        s["device"]["pointer_type"] = "mouse" if writer < n_mouse else "pen"
    return samples


@pytest.mark.parametrize("seed", range(5))
def test_every_split_gets_writers_of_each_device(seed):
    m = make_writer_split(mixed_devices(8, 4), label_source="expected", seed=seed)
    for split in ("train", "val", "test"):
        assert set(m.meta["counts"][split]["writers_by_main_device"]) == {"mouse", "pen"}, split
    assert not any("no writers using" in w for w in m.warnings)


def test_missing_device_in_a_split_is_warned():
    m = make_writer_split(mixed_devices(5, 1), label_source="expected")
    assert any("no writers using: pen" in w for w in m.warnings)
    assert m.meta["counts"]["train"]["writers_by_main_device"].get("pen") == 1  # the only pen writer trains


def test_manifest_roundtrip(tmp_path):
    m = make_writer_split(dataset(6), label_source="expected")
    loaded = Manifest.load(m.save(tmp_path / "split.json"))
    assert loaded.rows == m.rows
    assert loaded.meta == m.meta
    assert loaded.labels()[m.rows[0].sample_id] == 46


def test_manual_assignment_by_id_prefix():
    data = dataset(4)
    w = sorted({s["writer_id"] for s in data})
    m = make_writer_split(data, label_source="expected", assign={w[1]: "val", w[2]: "test", w[3]: "test"})
    check_writer_disjoint(m)
    by_writer = {r.writer_id: r.split for r in m.rows}
    assert by_writer == {w[0]: "train", w[1]: "val", w[2]: "test", w[3]: "test"}
    assert m.meta["assignment"] == "manual"
    assert m.meta["counts"]["test"]["writers"] == 2


def test_manual_assignment_accepts_short_prefixes():
    data = dataset(3)
    for s in data:                                   # make the ids differ in their first characters
        s["writer_id"] = s["writer_id"][-3:] + s["writer_id"]
    w = sorted({s["writer_id"] for s in data})
    m = make_writer_split(data, label_source="expected", assign={w[1][:5]: "val", w[2][:5]: "test"})
    assert {r.writer_id: r.split for r in m.rows}[w[0]] == "train"


@pytest.mark.parametrize("assign, message", [
    ({"nope": "val"}, "matches 0"),
    ({"00000000": "val"}, "matches 3"),
    ({"00000000-0000-4000-9000-000000000001": "dev"}, "unknown split"),
    ({"00000000-0000-4000-9000-000000000001": "val"}, "empty: test"),
])
def test_manual_assignment_errors(assign, message):
    with pytest.raises(ValueError, match=message):
        make_writer_split(dataset(3), label_source="expected", assign=assign)


def test_split_cli_writes_manifest(tmp_path):
    from kana_ml.split import main

    src = tmp_path / "samples.jsonl"
    src.write_text("\n".join(json.dumps(s, ensure_ascii=False) for s in dataset(3)), encoding="utf-8")
    out = tmp_path / "split.json"
    w = "00000000-0000-4000-9000-00000000000"
    assert main([str(src), "--out", str(out), "--label-source", "expected",
                 "--assign", f"{w}1=val", f"{w}2=test"]) == 0
    m = Manifest.load(out)
    assert m.meta["assignment"] == "manual" and len(m.ids("test")) == 5


def test_verified_or_expected_prefers_review_and_skips_unusable_and_rejected():
    samples = dataset(4)
    samples[0]["review"] = {"status": "verified", "verified_class_id": 50, "usable_for_training": True}
    samples[1]["review"] = {"status": "verified", "verified_class_id": 50, "usable_for_training": False}
    samples[2]["review"] = {"status": "rejected"}
    m = make_writer_split(samples, label_source="verified_or_expected")
    labels = m.labels()
    assert labels[samples[0]["sample_id"]] == 50
    assert samples[1]["sample_id"] not in labels and samples[2]["sample_id"] not in labels
    assert labels[samples[3]["sample_id"]] == samples[3]["task"]["expected_class_id"]
    assert m.meta["label_kinds"] == {"verified": 1, "expected": 17}
    assert any("17 of 18 labels are the prompted classes" in w for w in m.warnings)


def test_exercise_samples_are_skipped_unless_asked_for():
    samples = dataset(3)
    samples[0]["task"]["mode"] = "exercise"
    assert len(make_writer_split(samples, label_source="expected").rows) == 14
    both = make_writer_split(samples, label_source="expected", modes=("collection", "exercise"))
    assert len(both.rows) == 15


def test_same_person_writers_stay_together_and_count_once():
    samples = dataset(5)
    w = sorted({s["writer_id"] for s in samples})
    for seed in range(10):
        m = make_writer_split(samples, label_source="expected", seed=seed, same_person=[[w[3], w[4]]])
        split_of = {r.writer_id: r.split for r in m.rows}
        assert split_of[w[3]] == split_of[w[4]]
    m = make_writer_split(samples, label_source="expected", assign={w[1]: "val", w[3]: "test", w[4]: "test"},
                          same_person=[[w[3][-4:] and w[3], w[4]]])
    assert m.meta["counts"]["test"]["writers"] == 1 and m.meta["counts"]["test"]["writer_ids"] == 2
    assert m.meta["same_person"] == [[w[3][:8], w[4][:8]]]
    with pytest.raises(ValueError, match="different splits"):
        make_writer_split(samples, label_source="expected", assign={w[1]: "val", w[3]: "test", w[4]: "val"},
                          same_person=[[w[3], w[4]]])
