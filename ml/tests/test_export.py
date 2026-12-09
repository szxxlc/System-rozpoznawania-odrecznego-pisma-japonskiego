import copy
import gzip
import hashlib
import json
import sqlite3
from pathlib import Path

import pytest

from kana_ml.export import build_export, export, main as export_main
from kana_ml.samples import load_samples
from kana_ml.split import make_writer_split

REPO = Path(__file__).resolve().parents[2]
BASE = json.loads((REPO / "shared" / "examples" / "submission.json").read_text(encoding="utf-8"))


def writer(n: int) -> str:
    return f"{n:08x}-0000-4000-9000-{n:012d}"   # participant code: {n:08x}0000


def sample(n: int, w: int, review: dict | None, day: int = 1, pointer: str = "mouse") -> dict:
    s = copy.deepcopy(BASE)
    s["sample_id"] = f"00000000-0000-4000-8000-{n:012d}"
    s["writer_id"] = writer(w)
    s["created_at"] = f"2026-11-{day:02d}T10:00:00Z"
    s["device"]["pointer_type"] = pointer
    if review is not None:
        s["review"] = review
    return s


def verified(usable: bool = True, cls: int = 46) -> dict:
    return {"status": "verified", "verified_class_id": cls, "usable_for_training": usable}


def make_db(path: Path, records: list[dict], withdrawn: tuple[int, ...] = ()) -> Path:
    """Same layout as the backend's `samples` and `consents` tables."""
    with sqlite3.connect(path) as conn:
        conn.execute("CREATE TABLE samples (sample_id TEXT PRIMARY KEY, submission JSON, inference JSON, feedback JSON, review JSON)")
        conn.execute("CREATE TABLE consents (id INTEGER PRIMARY KEY, writer_id TEXT, consent_version TEXT, "
                     "accepted_at TEXT, received_at TEXT, withdrawn_at TEXT)")
        for r in records:
            submission = {k: v for k, v in r.items() if k != "review"}
            review = json.dumps(r["review"]) if "review" in r else None
            conn.execute("INSERT INTO samples VALUES (?, ?, NULL, NULL, ?)", (r["sample_id"], json.dumps(submission), review))
        for w in {int(r["writer_id"][-12:]) for r in records}:
            conn.execute("INSERT INTO consents (writer_id, consent_version, accepted_at, received_at, withdrawn_at) "
                         "VALUES (?, '1', '2026-11-01T00:00:00Z', '2026-11-01 00:00:00', ?)",
                         (writer(w), "2026-11-20 00:00:00" if w in withdrawn else None))
    conn.close()
    return path


@pytest.fixture
def db(tmp_path) -> Path:
    invalid = sample(9, 1, verified())
    invalid["strokes"] = []
    records = [
        sample(1, 1, verified(), day=1, pointer="mouse"),
        sample(2, 1, verified(usable=False), day=2),
        sample(3, 2, {"status": "rejected", "verified_class_id": None, "usable_for_training": False}, day=3),
        sample(4, 2, {"status": "unreviewed", "verified_class_id": None, "usable_for_training": False}, day=4),
        sample(5, 2, verified(cls=47), day=5, pointer="pen"),
        sample(6, 3, verified(), day=6, pointer="touch"),   # writer 3 withdrew consent
        sample(7, 4, None, day=7),                           # no review section at all
        invalid,
    ]
    return make_db(tmp_path / "kana.sqlite3", records, withdrawn=(3,))


def run(db: Path, tmp_path: Path, *args: str) -> tuple[int, dict | None, list[dict]]:
    out = tmp_path / "out"
    code = export_main([str(db), "--out", str(out), *args])
    if code:
        return code, None, []
    manifest = json.loads((out / "manifest.json").read_text(encoding="utf-8"))
    lines = (out / "samples.jsonl").read_text(encoding="utf-8").splitlines()
    return code, manifest, [json.loads(line) for line in lines]


def ids(records: list[dict]) -> list[int]:
    return [int(r["sample_id"][-12:]) for r in records]


def test_default_is_training_export_without_withdrawn_or_unreviewed(db, tmp_path):
    code, manifest, records = run(db, tmp_path)
    assert code == 0
    assert ids(records) == [1, 5]
    assert manifest["training_ready"] is True
    assert manifest["consent_filter"] == "applied"
    assert manifest["counts"] == {"samples": 2, "writers": 2, "classes": 2}
    assert manifest["rejected"] == 1
    assert manifest["rejected_details"][0]["sample_id"].endswith("9")
    assert manifest["excluded"]["consent_withdrawn"] == 1
    assert manifest["label_field"] == "review.verified_class_id"
    assert manifest["distributions"]["by_pointer_type"] == {"mouse": 1, "pen": 1}
    assert manifest["distributions"]["by_verified_class"] == {"46": 1, "47": 1}
    assert manifest["schema_versions"] == ["1.0.0"]
    assert manifest["source"] == {"name": "kana.sqlite3", "kind": "sqlite"}


def test_manifest_hash_matches_file_and_version(db, tmp_path):
    _, manifest, _ = run(db, tmp_path)
    digest = hashlib.sha256((tmp_path / "out" / "samples.jsonl").read_bytes()).hexdigest()
    assert manifest["sha256"] == digest
    prefix, day, short = manifest["dataset_version"].split("-")
    assert (prefix, short) == ("kana92", digest[:8]) and len(day) == 8


def test_unreviewed_never_in_default_export(db, tmp_path):
    _, _, records = run(db, tmp_path)
    assert all(r["review"]["status"] == "verified" and r["review"]["usable_for_training"] for r in records)


def test_withdrawn_writer_included_with_flag_is_not_training_ready(db, tmp_path):
    _, manifest, records = run(db, tmp_path, "--include-withdrawn")
    assert ids(records) == [1, 5, 6]
    assert manifest["training_ready"] is False
    assert manifest["consent_filter"] == "included_withdrawn"


def test_status_filter_is_not_training_ready(db, tmp_path):
    _, manifest, records = run(db, tmp_path, "--status", "rejected,unreviewed")
    assert ids(records) == [3, 4, 7]   # missing review counts as unreviewed
    assert manifest["training_ready"] is False
    _, manifest, records = run(db, tmp_path, "--force", "--status", "verified")
    assert ids(records) == [1, 2, 5]
    assert manifest["training_ready"] is False
    _, _, records = run(db, tmp_path, "--force", "--status", "all")
    assert ids(records) == [1, 2, 3, 4, 5, 7]


def test_date_and_pointer_filters(db, tmp_path):
    _, _, records = run(db, tmp_path, "--since", "2026-11-02", "--until", "2026-11-05", "--status", "all")
    assert ids(records) == [2, 3, 4, 5]   # until is inclusive for a bare date
    _, manifest, records = run(db, tmp_path, "--force", "--pointer", "pen")
    assert ids(records) == [5]
    assert manifest["filters"]["pointer_type"] == ["pen"]
    assert manifest["training_ready"] is True


def test_gzipped_backup_source(db, tmp_path):
    gz = tmp_path / "momo-2026-12-02.db.gz"
    gz.write_bytes(gzip.compress(db.read_bytes()))
    code, manifest, records = run(gz, tmp_path)
    assert code == 0 and ids(records) == [1, 5]
    assert manifest["source"]["name"] == "momo-2026-12-02.db.gz"


def test_export_round_trips_and_feeds_the_writer_split(tmp_path):
    records = [sample(i, i % 6, verified(), day=1 + i % 20, pointer=("mouse", "pen", "touch")[i % 3]) for i in range(30)]
    src = make_db(tmp_path / "kana.sqlite3", records)
    code, manifest, _ = run(src, tmp_path)
    assert code == 0
    loaded = load_samples(tmp_path / "out")          # manifest.json in the directory is ignored
    assert loaded.rejected == [] and len(loaded.samples) == manifest["counts"]["samples"] == 30
    assert make_writer_split(loaded.samples).meta["label_source"] == "verified"


def test_reexport_of_files_reports_missing_consent_info(tmp_path):
    src = make_db(tmp_path / "kana.sqlite3", [sample(1, 1, verified()), sample(2, 2, verified())])
    _, manifest, _ = run(src, tmp_path)
    assert export_main([str(tmp_path / "out" / "samples.jsonl"), "--out", str(tmp_path / "again")]) == 0
    again = json.loads((tmp_path / "again" / "manifest.json").read_text(encoding="utf-8"))
    assert again["consent_filter"] == "unavailable"
    assert again["sha256"] == manifest["sha256"]
    assert again["source"]["kind"] == "files"


def test_output_is_ordered_by_creation_time_then_id(tmp_path):
    records = [sample(2, 1, verified(), day=5), sample(3, 1, verified(), day=1), sample(1, 1, verified(), day=5)]
    _, _, out = run(make_db(tmp_path / "k.sqlite3", records), tmp_path)
    assert ids(out) == [3, 1, 2]


def test_non_empty_out_dir_refused_without_force(db, tmp_path, capsys):
    out = tmp_path / "out"
    out.mkdir()
    (out / "keep.txt").write_text("x")
    assert export_main([str(db), "--out", str(out)]) == 2
    assert "not empty" in capsys.readouterr().err
    assert not (out / "samples.jsonl").exists()
    assert export_main([str(db), "--out", str(out), "--force"]) == 0


def test_unreadable_source_and_bad_options_fail(tmp_path, db, capsys):
    assert export_main([str(tmp_path / "missing.db"), "--out", str(tmp_path / "o1")]) == 2
    broken = tmp_path / "broken.db"
    broken.write_bytes(b"not a database" * 100)
    assert export_main([str(broken), "--out", str(tmp_path / "o2")]) == 2
    assert export_main([str(db), "--out", str(tmp_path / "o3"), "--pointer", "stylus"]) == 2
    assert export_main([str(db), "--out", str(tmp_path / "o4"), "--since", "yesterday"]) == 2
    assert not (tmp_path / "o1").exists()
    capsys.readouterr()


def code(w: int) -> str:
    return f"{w:08x}0000"


def test_mode_filter(db, tmp_path):
    first, second = sample(1, 1, verified()), sample(8, 1, verified(), day=8)
    first["task"]["mode"], second["task"]["mode"] = "collection", "exercise"
    path = make_db(tmp_path / "modes.sqlite3", [first, second])
    _, manifest, out = run(path, tmp_path, "--mode", "exercise")
    assert ids(out) == [8]
    assert manifest["filters"]["mode"] == ["exercise"]
    assert manifest["training_ready"] is True
    _, manifest, out = run(path, tmp_path, "--force", "--mode", "collection,exercise")
    assert ids(out) == [1, 8]
    assert manifest["filters"]["mode"] == ["collection", "exercise"]


def test_writer_filter_normalizes_and_stays_training_ready(db, tmp_path):
    shown = code(2).upper()
    spaced = f"{shown[:4]} {shown[4:8]}-{shown[8:]}"
    _, manifest, records = run(db, tmp_path, "--writer", spaced)
    assert ids(records) == [5]
    assert manifest["filters"]["writers"] == [code(2)]
    assert manifest["training_ready"] is True
    _, manifest, records = run(db, tmp_path, "--force", "--writer", code(2), "--writer", f"{code(1)},{code(2)}")
    assert ids(records) == [1, 5]
    assert manifest["filters"]["writers"] == [code(1), code(2)]


def test_writer_filter_rejects_unknown_and_malformed_codes(db, tmp_path, capsys):
    assert export_main([str(db), "--out", str(tmp_path / "o1"), "--writer", code(99)]) == 2
    assert f"unknown writer code: {code(99)}" in capsys.readouterr().err
    assert export_main([str(db), "--out", str(tmp_path / "o2"), "--writer", "xyz"]) == 2
    assert "'xyz'" in capsys.readouterr().err
    assert export_main([str(db), "--out", str(tmp_path / "o3"), "--mode", "quiz"]) == 2
    assert not (tmp_path / "o1").exists()
    with pytest.raises(ValueError, match="invalid writer code"):
        build_export(db, writers=["0123"])


def test_build_export_bytes_equal_written_file(db, tmp_path):
    manifest = export(db, tmp_path / "out", writers=[code(1)])
    payload, built = build_export(db, writers=[code(1)])
    assert payload == (tmp_path / "out" / "samples.jsonl").read_bytes()
    assert built["sha256"] == manifest["sha256"] == hashlib.sha256(payload).hexdigest()
    assert built["counts"] == manifest["counts"]
