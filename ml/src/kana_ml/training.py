"""Training loop shared by the online and offline models, with a full experiment record.

Both models are fitted by `fit_and_record`, so they get the same optimizer, early
stopping, learning-rate schedule and the same files in the experiment directory:

* config.json   – written by the caller before training (settings, preprocessing, counts)
* history.json  – per-epoch loss / accuracy / learning rate
* summary.json  – training time, epochs, best epoch and validation scores, parameter
                  count, library versions and machine
* model.keras   – weights of the best epoch (restored by early stopping)

Requires the optional `train` extra (TensorFlow / Keras).
"""
from __future__ import annotations

import json
import platform
import sys
import time
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import keras
import numpy as np

MONITORS = ("val_loss", "val_accuracy")


@dataclass(frozen=True)
class TrainConfig:
    units: int = 64                    # BiLSTM only
    layers: int = 2                    # BiLSTM only
    dropout: float = 0.3               # BiLSTM only (the CNN has its own CnnConfig)
    learning_rate: float = 1e-3
    batch_size: int = 32
    max_epochs: int = 150
    patience: int = 15                 # early stopping on `monitor`
    monitor: str = "val_loss"          # "val_loss" | "val_accuracy"
    reduce_lr_patience: int = 5
    reduce_lr_factor: float = 0.5
    min_learning_rate: float = 1e-5
    augment: bool = True
    seed: int = 42

    def __post_init__(self) -> None:
        if self.monitor not in MONITORS:
            raise ValueError(f"monitor must be one of {MONITORS}")

    def to_dict(self, model_specific: bool = True) -> dict[str, Any]:
        d = asdict(self)
        if not model_specific:
            for key in ("units", "layers", "dropout"):
                d.pop(key)
        return d


def environment() -> dict[str, Any]:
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


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def fit_and_record(model: keras.Model, train_data: keras.utils.PyDataset, val_data: keras.utils.PyDataset,
                   out: Path, config: TrainConfig) -> dict[str, Any]:
    """Compile, fit with early stopping and save model, history and summary to `out`. Returns the summary."""
    model.compile(optimizer=keras.optimizers.Adam(config.learning_rate),
                  loss="sparse_categorical_crossentropy", metrics=["accuracy"])
    mode = "min" if config.monitor == "val_loss" else "max"
    callbacks = [
        keras.callbacks.EarlyStopping(monitor=config.monitor, mode=mode, patience=config.patience,
                                      restore_best_weights=True),
        keras.callbacks.ReduceLROnPlateau(monitor=config.monitor, mode=mode, factor=config.reduce_lr_factor,
                                          patience=config.reduce_lr_patience, min_lr=config.min_learning_rate),
    ]
    t0 = time.perf_counter()
    history = model.fit(train_data, validation_data=val_data, epochs=config.max_epochs, callbacks=callbacks,
                        verbose=2)
    train_time_s = time.perf_counter() - t0

    hist = {k: [float(v) for v in vals] for k, vals in history.history.items()}
    scores = np.array(hist[config.monitor])
    # the epoch whose weights early stopping restored (first best, as Keras keeps it)
    best_epoch = int(np.argmin(scores) if mode == "min" else np.argmax(scores))
    model.save(out / "model.keras")
    (out / "history.json").write_text(json.dumps(hist, indent=1), encoding="utf-8")
    summary = {
        "train_time_s": round(train_time_s, 2),
        "epochs_run": len(hist["loss"]),
        "best_epoch": best_epoch + 1,
        "monitor": config.monitor,
        "best_val_loss": hist["val_loss"][best_epoch],
        "best_val_accuracy": hist["val_accuracy"][best_epoch],
        "parameters": int(model.count_params()),
        "environment": environment(),
        "finished_at": now_iso(),
    }
    (out / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return summary


def write_config(out: Path, record: dict[str, Any]) -> None:
    (out / "config.json").write_text(json.dumps({**record, "started_at": now_iso()}, ensure_ascii=False, indent=2),
                                     encoding="utf-8")


def load_split(source: str, manifest_path: str) -> tuple[dict[str, list[dict[str, Any]]], Any] | None:
    """Train and val samples of a manifest, read from `source`; None (after printing why) if samples are missing."""
    from .samples import load_samples
    from .split import Manifest

    manifest = Manifest.load(manifest_path)
    by_id = {s["sample_id"]: s for s in load_samples(source).samples}
    missing = [r.sample_id for r in manifest.rows if r.sample_id not in by_id]
    if missing:
        print(f"{len(missing)} manifest samples are missing or invalid in the source, e.g. {missing[:3]}")
        return None
    for w in manifest.warnings:
        print(f"WARNING (manifest): {w}")
    return {sp: [by_id[i] for i in manifest.ids(sp)] for sp in ("train", "val")}, manifest


def manifest_meta(manifest_path: str, manifest: Any) -> dict[str, Any]:
    return {"manifest": {"path": str(manifest_path), **manifest.meta, "warnings": manifest.warnings}}
