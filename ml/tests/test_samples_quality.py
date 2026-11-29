import copy
import json
import sqlite3
from pathlib import Path

import pytest

from kana_ml.qc import main as qc_main
from kana_ml.quality import dataset_summary, flag_sample, sample_stats
from kana_ml.samples import load_samples

REPO = Path(__file__).resolve().parents[2]
EXAMPLES = REPO / "shared" / "examples"
SUBMISSION = json.loads((EXAMPLES / "submission.json").read_text(encoding="utf-8"))
RECORD = json.loads((EXAMPLES / "record.json").read_text(encoding="utf-8"))


def variant(i: int, writer: int = 0, base: dict = SUBMISSION) -> dict:
    s = copy.deepcopy(base)
    s["sample_id"] = f"00000000-0000-4000-8000-{i:012d}"
    s["writer_id"] = f"00000000-0000-4000-9000-{writer:012d}"
    return s


def make_backend_db(path: Path, records: list[dict]) -> Path:
    """Same layout as the backend's `samples` table (submission + server-set JSON columns)."""
    with sqlite3.connect(path) as conn:
        conn.execute("CREATE TABLE samples (sample_id TEXT PRIMARY KEY, submission JSON, inference JSON, feedback JSON)")
        for r in records:
            submission = {k: v for k, v in r.items() if k not in ("inference", "feedback", "review")}
            conn.execute(
                "INSERT INTO samples VALUES (?, ?, ?, ?)",
                (r["sample_id"], json.dumps(submission), json.dumps(r.get("inference")) if r.get("inference") else None,
                 json.dumps(r.get("feedback")) if r.get("feedback") else None),
            )
    return path


def test_load_from_backend_database_keeps_server_sections(tmp_path):
    db = make_backend_db(tmp_path / "kana.sqlite3", [variant(1), variant(2, base=RECORD)])
    result = load_samples(db)
    assert result.rejected == []
    assert len(result.samples) == 2
    assert result.samples[1]["inference"]["model_version"] == "mock"
    assert "inference" not in result.samples[0]


def test_load_from_json_directory_reports_invalid_and_duplicates(tmp_path):
    (tmp_path / "a.json").write_text(json.dumps(variant(1)), encoding="utf-8")
    (tmp_path / "b.json").write_text(json.dumps(variant(1)), encoding="utf-8")  # duplicate id
    broken = variant(3)
    broken["strokes"] = []
    (tmp_path / "c.jsonl").write_text(json.dumps(broken) + "\n", encoding="utf-8")
    result = load_samples(tmp_path)
    assert len(result.samples) == 1
    reasons = dict(result.rejected)
    assert "duplicate sample_id" in reasons[variant(1)["sample_id"]]
    assert reasons[variant(3)["sample_id"]]


def test_unsupported_source_is_rejected(tmp_path):
    with pytest.raises(ValueError):
        load_samples(tmp_path / "samples.csv")


def test_sample_stats_of_example():
    st = sample_stats(SUBMISSION)
    assert st.n_strokes == 2
    assert st.n_points == 11
    assert st.duration_ms == 452
    assert flag_sample(SUBMISSION) == []


def test_flags_tiny_and_slow_drawing():
    s = variant(1)
    for stroke in s["strokes"]:
        for p in stroke["points"]:
            p["x"], p["y"] = 100 + p["x"] / 100, 100 + p["y"] / 100
    s["strokes"][1]["points"][-1]["t"] = 60_000
    flags = " ".join(flag_sample(s))
    assert "very small drawing" in flags
    assert "took 60 s" in flags


def test_dataset_summary_counts_writers_and_missing_classes():
    samples = [variant(1, writer=1), variant(2, writer=2), variant(3, writer=2)]
    summary = dataset_summary(samples)
    assert summary["samples"] == 3
    assert summary["writers"] == 2
    assert summary["classes_present"] == 1
    assert len(summary["missing_classes"]) == 91
    assert summary["writers_per_class_min"] == 2
    assert summary["pointer_types"] == {"mouse": 3}


def test_qc_command_writes_plot(tmp_path, capsys):
    db = make_backend_db(tmp_path / "kana.sqlite3", [variant(i, writer=i % 3) for i in range(8)])
    assert qc_main([str(db), "--out", str(tmp_path / "qc")]) == 0
    assert (tmp_path / "qc" / "samples.png").stat().st_size > 0
    assert "8 valid samples" in capsys.readouterr().out
