"""Training of the online BiLSTM with a full experiment record.

    python -m kana_ml.train_online <source> --manifest split.json [--name NAME] [--out-root ml/experiments]
        [--no-augment] [--ablation none|no-dt|shuffled-order] [--monitor val_loss|val_accuracy]
        [--patience N] [--max-epochs N] [--seed N]

`source` is anything `load_samples` accepts (backend database, export directory, JSONL).
Training uses the manifest's train split, early stopping uses its val split; the test
split is never touched here (evaluation: task #20). Each run writes to
`<out-root>/<timestamp>-<name>/` (files described in `kana_ml.training`; config.json
also holds the preprocessing settings with their fingerprint and the ablation name).

Requires the optional `train` extra (TensorFlow / Keras).
"""
from __future__ import annotations

import argparse
import json
import math
import random
from datetime import datetime
from pathlib import Path
from typing import Any

import keras
import numpy as np

from .augment import AugmentConfig, augment_sample
from .class_set import load_class_set
from .online_model import build_online_bilstm
from .preprocessing import FEATURES, OnlineConfig, build_online_dataset
from .training import MONITORS, TrainConfig, fit_and_record, load_split, manifest_meta, write_config

__all__ = ["ABLATIONS", "OnlineBatches", "TrainConfig", "train_online"]

# Online ablations: what the trajectory model loses when one kind of information is hidden.
ABLATIONS: dict[str, OnlineConfig] = {
    "none": OnlineConfig(),
    "no-dt": OnlineConfig(features=tuple(f for f in FEATURES if f != "dt")),
    "shuffled-order": OnlineConfig(stroke_order="shuffled"),
}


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
    train_data = OnlineBatches(train, y_train, online, config.batch_size, config.seed,
                               augment=augment if config.augment else None, shuffle=True)
    val_data = OnlineBatches(val, y_val, online, config.batch_size, config.seed)

    write_config(out, {
        "model": "online_bilstm",
        "train": config.to_dict(),
        "preprocessing": {**online.to_dict(), "fingerprint": online.fingerprint},
        "augmentation": augment.to_dict() if config.augment else None,
        "class_set_version": class_set.version,
        "counts": {"train": len(train), "val": len(val),
                   "train_writers": len({s["writer_id"] for s in train}),
                   "val_writers": len({s["writer_id"] for s in val})},
        **(extra_meta or {}),
    })
    return fit_and_record(model, train_data, val_data, out, config)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("source", help="backend SQLite file, export directory or .jsonl file")
    parser.add_argument("--manifest", required=True, help="split manifest (kana_ml.split)")
    parser.add_argument("--name", default="online-bilstm")
    parser.add_argument("--out-root", default="ml/experiments")
    parser.add_argument("--no-augment", action="store_true")
    parser.add_argument("--ablation", choices=sorted(ABLATIONS), default="none",
                        help="hide timing (no-dt) or stroke order (shuffled-order) from the model")
    parser.add_argument("--max-epochs", type=int, default=TrainConfig.max_epochs)
    parser.add_argument("--patience", type=int, default=TrainConfig.patience)
    parser.add_argument("--monitor", choices=MONITORS, default=TrainConfig.monitor)
    parser.add_argument("--seed", type=int, default=TrainConfig.seed)
    args = parser.parse_args(argv)

    loaded = load_split(args.source, args.manifest)
    if loaded is None:
        return 1
    split, manifest = loaded
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    config = TrainConfig(augment=not args.no_augment, max_epochs=args.max_epochs, patience=args.patience,
                         monitor=args.monitor, seed=args.seed)
    summary = train_online(split["train"], split["val"], manifest.labels(), Path(args.out_root) / f"{stamp}-{args.name}",
                           config, ABLATIONS[args.ablation],
                           extra_meta={"ablation": args.ablation, **manifest_meta(args.manifest, manifest)})
    print(json.dumps({k: v for k, v in summary.items() if k != "environment"}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
