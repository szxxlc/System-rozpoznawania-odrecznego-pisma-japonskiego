"""Training of the online BiLSTM with a full experiment record.

    python -m kana_ml.train_online <source> --manifest split.json [--name NAME] [--out-root ml/experiments]

`source` is anything `load_samples` accepts (backend database, export directory, JSONL).
Training uses the manifest's train split, early stopping uses its val split; the test
split is never touched here (evaluation: task #20). Each run writes to
`<out-root>/<timestamp>-<name>/`:

* config.json   – training, preprocessing (with fingerprint) and augmentation settings,
                  class set and manifest metadata, sample counts
* history.json  – per-epoch loss / accuracy / learning rate
* summary.json  – training time, epochs, best epoch and validation scores, parameter
                  count, library versions and machine
* model.keras   – weights of the best epoch (restored by early stopping)

Requires the optional `train` extra (TensorFlow / Keras).
"""
from __future__ import annotations

import argparse
import json
import math
import platform
import random
import sys
import time
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import keras
import numpy as np

from .augment import AugmentConfig, augment_sample
from .class_set import load_class_set
from .online_model import build_online_bilstm
from .preprocessing import OnlineConfig, build_online_dataset
from .samples import load_samples
from .split import Manifest


@dataclass(frozen=True)
class TrainConfig:
    units: int = 64
    layers: int = 2
    dropout: float = 0.3
    learning_rate: float = 1e-3
    batch_size: int = 32
    max_epochs: int = 150
    patience: int = 15                 # early stopping on validation loss
    reduce_lr_patience: int = 5
    reduce_lr_factor: float = 0.5
    min_learning_rate: float = 1e-5
    augment: bool = True
    seed: int = 42


class OnlineBatches(keras.utils.PyDataset):
    """Batches of (points, mask) -> labels; training batches are reshuffled and re-augmented every epoch."""

    def __init__(self, samples: list[dict[str, Any]], labels: np.ndarray, online: OnlineConfig, batch_size: int,
                 seed: int, augment: AugmentConfig | None = None, shuffle: bool = False):
        super().__init__()
        self.samples, self.labels, self.online = samples, labels, online
        self.batch_size, self.seed, self.augment, self.shuffle = batch_size, seed, augment, shuffle
        self.epoch = 0
        self.order = list(range(len(samples)))
        self._reorder()
        self._fixed = None if augment else build_online_dataset(samples, online)  # no augmentation: compute once

    def _reorder(self) -> None:
        if self.shuffle:
            random.Random(f"{self.seed}-order-{self.epoch}").shuffle(self.order)

    def __len__(self) -> int:
        return math.ceil(len(self.samples) / self.batch_size)

    def __getitem__(self, index: int):
        idx = self.order[index * self.batch_size:(index + 1) * self.batch_size]
        if self._fixed is not None:
            X, mask = self._fixed[0][idx], self._fixed[1][idx]
        else:
            batch = [augment_sample(self.samples[i], random.Random(f"{self.seed}-aug-{self.epoch}-{i}"), self.augment)
                     for i in idx]
            X, mask = build_online_dataset(batch, self.online)
        return {"points": X, "mask": mask}, self.labels[idx]

    def on_epoch_end(self) -> None:
        self.epoch += 1
        self._reorder()


def _environment() -> dict[str, Any]:
    import tensorflow as tf

    return {
        "python": sys.version.split()[0],
        "tensorflow": tf.__version__,
        "keras": keras.__version__,
        "numpy": np.__version__,
        "platform": platform.platform(),
        "processor": platform.processor() or platform.machine(),
        "gpus": [d.name for d in tf.config.list_physical_devices("GPU")],
    }


def train_online(train: list[dict[str, Any]], val: list[dict[str, Any]], labels: dict[str, int], out_dir: str | Path,
                 config: TrainConfig = TrainConfig(), online: OnlineConfig = OnlineConfig(),
                 augment: AugmentConfig = AugmentConfig(), extra_meta: dict[str, Any] | None = None) -> dict[str, Any]:
    """Train on `train`, early-stop on `val`; labels maps sample_id -> class id. Returns the summary."""
    if not train or not val:
        raise ValueError("Both train and val samples are required")
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=False)  # never overwrite an earlier experiment
    keras.utils.set_random_seed(config.seed)

    class_set = load_class_set()
    y_train = np.array([labels[s["sample_id"]] for s in train], dtype=np.int32)
    y_val = np.array([labels[s["sample_id"]] for s in val], dtype=np.int32)

    model = build_online_bilstm(online.max_len, len(online.features), len(class_set),
                                units=config.units, layers=config.layers, dropout=config.dropout)
    model.compile(optimizer=keras.optimizers.Adam(config.learning_rate),
                  loss="sparse_categorical_crossentropy", metrics=["accuracy"])

    train_data = OnlineBatches(train, y_train, online, config.batch_size, config.seed,
                               augment=augment if config.augment else None, shuffle=True)
    val_data = OnlineBatches(val, y_val, online, config.batch_size, config.seed)

    started_at = datetime.now(timezone.utc)
    (out / "config.json").write_text(json.dumps({
        "model": "online_bilstm",
        "train": asdict(config),
        "preprocessing": {**online.to_dict(), "fingerprint": online.fingerprint},
        "augmentation": augment.to_dict() if config.augment else None,
        "class_set_version": class_set.version,
        "counts": {"train": len(train), "val": len(val),
                   "train_writers": len({s["writer_id"] for s in train}),
                   "val_writers": len({s["writer_id"] for s in val})},
        "started_at": started_at.isoformat().replace("+00:00", "Z"),
        **(extra_meta or {}),
    }, ensure_ascii=False, indent=2), encoding="utf-8")

    callbacks = [
        keras.callbacks.EarlyStopping(monitor="val_loss", patience=config.patience, restore_best_weights=True),
        keras.callbacks.ReduceLROnPlateau(monitor="val_loss", factor=config.reduce_lr_factor,
                                          patience=config.reduce_lr_patience, min_lr=config.min_learning_rate),
    ]
    t0 = time.perf_counter()
    history = model.fit(train_data, validation_data=val_data, epochs=config.max_epochs, callbacks=callbacks,
                        verbose=2)
    train_time_s = time.perf_counter() - t0

    hist = {k: [float(v) for v in vals] for k, vals in history.history.items()}
    best_epoch = int(np.argmin(hist["val_loss"]))
    model.save(out / "model.keras")
    (out / "history.json").write_text(json.dumps(hist, indent=1), encoding="utf-8")
    summary = {
        "train_time_s": round(train_time_s, 2),
        "epochs_run": len(hist["loss"]),
        "best_epoch": best_epoch + 1,
        "best_val_loss": hist["val_loss"][best_epoch],
        "best_val_accuracy": hist["val_accuracy"][best_epoch],
        "parameters": int(model.count_params()),
        "environment": _environment(),
        "finished_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
    }
    (out / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return summary


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("source", help="backend SQLite file, export directory or .jsonl file")
    parser.add_argument("--manifest", required=True, help="split manifest (kana_ml.split)")
    parser.add_argument("--name", default="online-bilstm")
    parser.add_argument("--out-root", default="ml/experiments")
    parser.add_argument("--no-augment", action="store_true")
    parser.add_argument("--max-epochs", type=int, default=TrainConfig.max_epochs)
    parser.add_argument("--seed", type=int, default=TrainConfig.seed)
    args = parser.parse_args(argv)

    manifest = Manifest.load(args.manifest)
    loaded = load_samples(args.source)
    by_id = {s["sample_id"]: s for s in loaded.samples}
    missing = [r.sample_id for r in manifest.rows if r.sample_id not in by_id]
    if missing:
        print(f"{len(missing)} manifest samples are missing or invalid in the source, e.g. {missing[:3]}")
        return 1
    split = {sp: [by_id[i] for i in manifest.ids(sp)] for sp in ("train", "val")}
    for w in manifest.warnings:
        print(f"WARNING (manifest): {w}")

    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    config = TrainConfig(augment=not args.no_augment, max_epochs=args.max_epochs, seed=args.seed)
    summary = train_online(split["train"], split["val"], manifest.labels(), Path(args.out_root) / f"{stamp}-{args.name}",
                           config, extra_meta={"manifest": {"path": str(args.manifest), **manifest.meta,
                                                            "warnings": manifest.warnings}})
    print(json.dumps({k: v for k, v in summary.items() if k != "environment"}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
