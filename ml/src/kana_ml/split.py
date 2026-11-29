"""Writer-disjoint train / validation / test split saved as a manifest.

A writer's samples always land in exactly one split, so test results measure how a
model handles handwriting of people it has never seen. Writers are also spread so
that every split contains writers of each input device (mouse / pen / touch), judged
by the device a writer used most. The manifest is the single
source of truth for experiments: online and offline models read the same file, so
each `sample_id` has the same split in both.

Labels: by default only reviewed samples are used, labelled with `verified_class_id`.
For preliminary experiments before review exists, `label_source="expected"` uses the
prompted class instead; the manifest records this so results are reported honestly.
"""
from __future__ import annotations

import hashlib
import json
import random
from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

MANIFEST_VERSION = "split-v1"
SPLITS = ("train", "val", "test")
MIN_WRITERS_PER_SPLIT = 2   # fewer writers per split -> results say little about new writers


@dataclass(frozen=True)
class ManifestRow:
    sample_id: str
    writer_id: str
    class_id: int
    pointer_type: str
    split: str


@dataclass
class Manifest:
    rows: list[ManifestRow]
    meta: dict[str, Any]
    warnings: list[str] = field(default_factory=list)

    def ids(self, split: str) -> list[str]:
        return [r.sample_id for r in self.rows if r.split == split]

    def labels(self) -> dict[str, int]:
        return {r.sample_id: r.class_id for r in self.rows}

    def save(self, path: str | Path) -> Path:
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        data = {"meta": self.meta, "warnings": self.warnings, "rows": [r.__dict__ for r in self.rows]}
        path.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        return path

    @classmethod
    def load(cls, path: str | Path) -> Manifest:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        return cls([ManifestRow(**r) for r in data["rows"]], data["meta"], data.get("warnings", []))


def _label(sample: dict[str, Any], label_source: str) -> int | None:
    review = sample.get("review") or {}
    if review.get("status") == "rejected":
        return None
    if label_source == "verified":
        if review.get("status") == "verified" and review.get("usable_for_training"):
            return review["verified_class_id"]
        return None
    return sample["task"]["expected_class_id"]


def _main_device(writer_samples: list[tuple[dict[str, Any], int]]) -> str:
    """The pointer type a writer used most often (ties broken alphabetically)."""
    counts = Counter(s["device"]["pointer_type"] for s, _ in writer_samples)
    return min(counts, key=lambda d: (-counts[d], d))


def _next_device(groups: dict[str, list[str]], taken: Counter[str]) -> str:
    """Device group to take the next writer from, so every split gets a mix of devices.

    Prefers devices this split has the fewest writers of, and never takes the last
    writer of a device while other devices still have spare writers (train keeps one)."""
    spare = [d for d, ws in groups.items() if len(ws) > 1]
    candidates = spare or [d for d, ws in groups.items() if ws]
    return min(candidates, key=lambda d: (taken[d], -len(groups[d]), d))


def make_writer_split(samples: list[dict[str, Any]], ratios: tuple[float, float, float] = (0.7, 0.15, 0.15),
                      seed: int = 42, label_source: str = "verified") -> Manifest:
    """Assign whole writers to splits so that each split gets roughly its share of samples."""
    if label_source not in ("verified", "expected"):
        raise ValueError("label_source must be 'verified' or 'expected'")
    if abs(sum(ratios) - 1.0) > 1e-9 or any(r <= 0 for r in ratios):
        raise ValueError("ratios must be positive and sum to 1")

    labelled = [(s, lbl) for s in samples if (lbl := _label(s, label_source)) is not None]
    by_writer: dict[str, list[tuple[dict[str, Any], int]]] = {}
    for s, lbl in labelled:
        by_writer.setdefault(s["writer_id"], []).append((s, lbl))
    writers = sorted(by_writer)
    if len(writers) < len(SPLITS):
        raise ValueError(f"Need at least {len(SPLITS)} writers for a writer-disjoint split, got {len(writers)}")

    random.Random(seed).shuffle(writers)
    device = {w: _main_device(by_writer[w]) for w in writers}
    groups: dict[str, list[str]] = {}
    for w in writers:
        groups.setdefault(device[w], []).append(w)

    total = len(labelled)
    # test and val are filled first (one writer at a time) until they reach their share; the rest is train
    assignment: dict[str, str] = {}
    for split, ratio, reserve in (("test", ratios[2], 2), ("val", ratios[1], 1)):
        # `reserve` writers stay for the splits filled later, so no split ends up empty
        target, count = ratio * total, 0
        taken: Counter[str] = Counter()
        while (count == 0 or count < target) and sum(map(len, groups.values())) > reserve:
            w = groups[_next_device(groups, taken)].pop()
            assignment[w] = split
            taken[device[w]] += 1
            count += len(by_writer[w])
    for group in groups.values():
        for w in group:
            assignment[w] = "train"

    rows = sorted(
        (ManifestRow(s["sample_id"], s["writer_id"], lbl, s["device"]["pointer_type"], assignment[s["writer_id"]])
         for s, lbl in labelled),
        key=lambda r: r.sample_id,
    )
    writers_per_split = Counter(assignment.values())
    warnings = [f"split '{sp}' has only {writers_per_split[sp]} writer(s)"
                for sp in SPLITS if writers_per_split[sp] < MIN_WRITERS_PER_SPLIT]
    all_devices = set(groups)
    for sp in SPLITS:
        missing = all_devices - {device[w] for w, s in assignment.items() if s == sp}
        if missing:
            warnings.append(f"split '{sp}' has no writers using: {', '.join(sorted(missing))}")
    if label_source == "expected":
        warnings.append("labels are the prompted classes (not reviewed) – preliminary results only")
    skipped = len(samples) - len(labelled)
    if skipped:
        warnings.append(f"{skipped} sample(s) skipped (rejected or without a usable label)")

    class_sets = sorted({s["class_set_version"] for s, _ in labelled})
    meta = {
        "manifest_version": MANIFEST_VERSION,
        "created_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "seed": seed,
        "ratios": dict(zip(SPLITS, ratios)),
        "label_source": label_source,
        "class_set_versions": class_sets,
        "dataset_fingerprint": hashlib.sha256("\n".join(r.sample_id for r in rows).encode()).hexdigest()[:12],
        "counts": {sp: {"samples": sum(r.split == sp for r in rows), "writers": writers_per_split[sp],
                        "writers_by_main_device": dict(Counter(device[w] for w, s in assignment.items() if s == sp)),
                        "samples_by_pointer_type": dict(Counter(r.pointer_type for r in rows if r.split == sp))}
                   for sp in SPLITS},
    }
    manifest = Manifest(rows, meta, warnings)
    check_writer_disjoint(manifest)
    return manifest


def check_writer_disjoint(manifest: Manifest) -> None:
    seen: dict[str, str] = {}
    for r in manifest.rows:
        if seen.setdefault(r.writer_id, r.split) != r.split:
            raise AssertionError(f"writer {r.writer_id} appears in '{seen[r.writer_id]}' and '{r.split}'")
