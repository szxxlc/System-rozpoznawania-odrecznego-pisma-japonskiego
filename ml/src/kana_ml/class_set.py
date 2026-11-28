"""Access to the shared class set (shared/classes.json)."""
from __future__ import annotations

import json
import os
from dataclasses import dataclass
from pathlib import Path

# ml/src/kana_ml/class_set.py -> repository root is three levels above src/
_DEFAULT_PATH = Path(__file__).resolve().parents[3] / "shared" / "classes.json"


@dataclass(frozen=True)
class KanaClass:
    id: int
    character: str
    romaji: str
    script: str
    active: bool


@dataclass(frozen=True)
class ClassSet:
    version: str
    classes: tuple[KanaClass, ...]

    def __len__(self) -> int:
        return len(self.classes)

    def by_id(self, class_id: int) -> KanaClass:
        return self.classes[class_id]

    @property
    def active_ids(self) -> list[int]:
        return [c.id for c in self.classes if c.active]


def load_class_set(path: str | Path | None = None) -> ClassSet:
    """Load the class set; the path can be overridden with KANA_CLASSES_PATH."""
    path = Path(path or os.environ.get("KANA_CLASSES_PATH") or _DEFAULT_PATH)
    data = json.loads(path.read_text(encoding="utf-8"))
    classes = tuple(
        KanaClass(c["id"], c["character"], c["romaji"], c["script"], c["active"]) for c in data["classes"]
    )
    if [c.id for c in classes] != list(range(len(classes))):
        raise ValueError(f"class ids in {path} must be 0..N-1 in order")
    return ClassSet(data["class_set_version"], classes)
