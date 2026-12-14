"""Writer-disjoint train / validation / test split saved as a manifest.

A writer's samples always land in exactly one split, so test results measure how a
model handles handwriting of people it has never seen. Writers are also spread so
that every split contains writers of each input device (mouse / pen / touch), judged
by the device a writer used most. The manifest is the single
source of truth for experiments: online and offline models read the same file, so
each `sample_id` has the same split in both.

Labels: by default only reviewed samples are used, labelled with `verified_class_id`.
For preliminary experiments before review exists, `label_source="expected"` uses the
prompted class instead; `label_source="verified_or_expected"` uses the reviewed label
where a review exists and the prompted class elsewhere (when only part of the data
is reviewed). Rejected samples are always skipped. The manifest records the label
source and how many labels of each kind were used, so results are reported honestly.

Only dataset-collection samples are used by default (`modes`): in exercise mode the
character is written from memory without the reference glyph, so the prompted class
is a much weaker label.

Two writer ids that belong to one person (e.g. the same participant registered
twice) can be declared with `same_person`; they then always land in the same split.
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
LABEL_SOURCES = ("verified", "expected", "verified_or_expected")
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


def _label(sample: dict[str, Any], label_source: str) -> tuple[int, str] | None:
    """(class id, kind of label) or None if the sample must not be used."""
    review = sample.get("review") or {}
    status = review.get("status")
    if status == "rejected":
        return None
    if status == "verified" and label_source in ("verified", "verified_or_expected"):
        return (review["verified_class_id"], "verified") if review.get("usable_for_training") else None
    if label_source == "verified":
        return None
    return sample["task"]["expected_class_id"], "expected"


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


def _auto_assignment(writers: list[str], by_writer: dict[str, list[tuple[dict[str, Any], int]]],
                     device: dict[str, str], ratios: tuple[float, float, float], seed: int,
                     total: int) -> dict[str, str]:
    writers = list(writers)
    random.Random(seed).shuffle(writers)
    groups: dict[str, list[str]] = {}
    for w in writers:
        groups.setdefault(device[w], []).append(w)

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
    return assignment


def _resolve_writer(writers: list[str], key: str) -> str:
    """Full writer id for a full id or a unique prefix (e.g. the first 8 characters shown in reports)."""
    matches = [w for w in writers if w.startswith(key)]
    if len(matches) != 1:
        raise ValueError(f"writer '{key}' matches {len(matches)} writers in the data, expected exactly 1")
    return matches[0]


def _manual_assignment(writers: list[str], manual: dict[str, str]) -> dict[str, str]:
    """Resolve a hand-made writer -> split mapping. Keys may be full writer ids or unique prefixes;
    writers not listed go to train."""
    assignment: dict[str, str] = {}
    for key, split in manual.items():
        if split not in SPLITS:
            raise ValueError(f"unknown split '{split}' for writer '{key}'; use one of {SPLITS}")
        writer = _resolve_writer(writers, key)
        if writer in assignment:
            raise ValueError(f"writer '{key}' is listed twice")
        assignment[writer] = split
    for w in writers:
        assignment.setdefault(w, "train")
    missing = [sp for sp in SPLITS if sp not in assignment.values()]
    if missing:
        raise ValueError(f"manual assignment leaves split(s) empty: {', '.join(missing)}")
    return assignment


def make_writer_split(samples: list[dict[str, Any]], ratios: tuple[float, float, float] = (0.7, 0.15, 0.15),
                      seed: int = 42, label_source: str = "verified",
                      assign: dict[str, str] | None = None,
                      same_person: list[list[str]] | None = None,
                      modes: tuple[str, ...] = ("collection",)) -> Manifest:
    """Assign whole writers to splits so that each split gets roughly its share of samples.

    With `assign` ({writer id or unique prefix: split}) the writers are placed by hand instead
    (useful while there are only a few writers); unlisted writers go to train and `ratios` and
    `seed` are only recorded. `same_person` lists groups of writer ids (or unique prefixes) of one
    person; such writers are kept in one split and counted once."""
    if label_source not in LABEL_SOURCES:
        raise ValueError(f"label_source must be one of {LABEL_SOURCES}")
    if abs(sum(ratios) - 1.0) > 1e-9 or any(r <= 0 for r in ratios):
        raise ValueError("ratios must be positive and sum to 1")

    in_mode = [s for s in samples if s["task"].get("mode", "collection") in modes]
    labelled, label_kinds = [], Counter()
    for s in in_mode:
        if (got := _label(s, label_source)) is not None:
            labelled.append((s, got[0]))
            label_kinds[got[1]] += 1
    by_writer: dict[str, list[tuple[dict[str, Any], int]]] = {}
    for s, lbl in labelled:
        by_writer.setdefault(s["writer_id"], []).append((s, lbl))
    writers = sorted(by_writer)

    # one person with several writer ids: split them as one "unit" under the first id
    person = {w: w for w in writers}
    groups_resolved = []
    for group in same_person or []:
        ids = [_resolve_writer(writers, key) for key in group]
        if len(set(ids)) != len(ids) or any(person[i] != i for i in ids):
            raise ValueError(f"writer listed twice in same_person: {group}")
        for i in ids[1:]:
            person[i] = ids[0]
        groups_resolved.append(ids)
    units = sorted(set(person.values()))
    if len(units) < len(SPLITS):
        raise ValueError(f"Need at least {len(SPLITS)} writers for a writer-disjoint split, got {len(units)}")
    by_unit: dict[str, list[tuple[dict[str, Any], int]]] = {}
    for w in writers:
        by_unit.setdefault(person[w], []).extend(by_writer[w])

    device = {u: _main_device(by_unit[u]) for u in units}
    all_devices = set(device.values())
    if assign is not None:
        manual = _manual_assignment(writers, assign)
        for ids in groups_resolved:
            if len({manual[i] for i in ids}) > 1:
                raise ValueError(f"writers of one person are assigned to different splits: {[i[:8] for i in ids]}")
        unit_assignment = {u: manual[u] for u in units}
    else:
        unit_assignment = _auto_assignment(units, by_unit, device, ratios, seed, len(labelled))
    assignment = {w: unit_assignment[person[w]] for w in writers}

    rows = sorted(
        (ManifestRow(s["sample_id"], s["writer_id"], lbl, s["device"]["pointer_type"], assignment[s["writer_id"]])
         for s, lbl in labelled),
        key=lambda r: r.sample_id,
    )
    writers_per_split = Counter(unit_assignment.values())   # people, not writer ids
    warnings = [f"split '{sp}' has only {writers_per_split[sp]} writer(s)"
                for sp in SPLITS if writers_per_split[sp] < MIN_WRITERS_PER_SPLIT]
    for sp in SPLITS:
        missing = all_devices - {device[u] for u, s in unit_assignment.items() if s == sp}
        if missing:
            warnings.append(f"split '{sp}' has no writers using: {', '.join(sorted(missing))}")
    if label_source == "expected":
        warnings.append("labels are the prompted classes (not reviewed) – preliminary results only")
    elif label_source == "verified_or_expected" and label_kinds["expected"]:
        warnings.append(f"{label_kinds['expected']} of {len(labelled)} labels are the prompted classes (not reviewed)")
    if len(in_mode) < len(samples):
        warnings.append(f"{len(samples) - len(in_mode)} sample(s) skipped (mode not in {list(modes)})")
    skipped = len(in_mode) - len(labelled)
    if skipped:
        warnings.append(f"{skipped} sample(s) skipped (rejected or without a usable label)")

    class_sets = sorted({s["class_set_version"] for s, _ in labelled})
    meta = {
        "manifest_version": MANIFEST_VERSION,
        "created_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "seed": seed,
        "ratios": dict(zip(SPLITS, ratios)),
        "assignment": "manual" if assign is not None else "auto",
        "label_source": label_source,
        "label_kinds": dict(label_kinds),
        "modes": list(modes),
        "same_person": [[i[:8] for i in ids] for ids in groups_resolved],
        "class_set_versions": class_sets,
        "dataset_fingerprint": hashlib.sha256("\n".join(r.sample_id for r in rows).encode()).hexdigest()[:12],
        "counts": {sp: {"samples": sum(r.split == sp for r in rows), "writers": writers_per_split[sp],
                        "writer_ids": sum(1 for s in assignment.values() if s == sp),
                        "writers_by_main_device": dict(Counter(device[u] for u, s in unit_assignment.items() if s == sp)),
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


def main(argv: list[str] | None = None) -> int:
    import argparse

    from kana_ml.samples import load_samples

    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("source", help="backend SQLite file, export directory or .jsonl file")
    parser.add_argument("--out", required=True, help="where to save the manifest JSON")
    parser.add_argument("--label-source", choices=LABEL_SOURCES, default="verified")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--assign", nargs="+", metavar="WRITER=SPLIT",
                        help="place writers by hand (writer id or unique prefix); unlisted writers go to train")
    parser.add_argument("--same-person", nargs="+", action="append", metavar="WRITER",
                        help="writer ids (or prefixes) of one person; repeat the option for more people")
    parser.add_argument("--include-exercise", action="store_true", help="also use exercise-mode samples")
    args = parser.parse_args(argv)

    assign = None
    if args.assign:
        pairs = [a.split("=", 1) for a in args.assign]
        if any(len(p) != 2 for p in pairs):
            parser.error("--assign expects WRITER=SPLIT pairs")
        assign = dict(pairs)
    manifest = make_writer_split(load_samples(args.source).samples, seed=args.seed,
                                 label_source=args.label_source, assign=assign, same_person=args.same_person,
                                 modes=("collection", "exercise") if args.include_exercise else ("collection",))
    path = manifest.save(args.out)
    print(json.dumps(manifest.meta["counts"], indent=2))
    for w in manifest.warnings:
        print(f"WARNING: {w}")
    print(f"saved {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
