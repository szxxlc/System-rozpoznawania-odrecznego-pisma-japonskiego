"""Offline (image) classifier: a plain CNN of Conv -> MaxPool -> Dropout blocks.

Adapted from the CNN of the author's engineering thesis (256x256 ETL images, six
blocks of 32...1024 filters, ~94.5% on ETL): the same block structure, scaled down
for the 64x64 images of `kana_ml.rasterize` (four blocks, 'same' padding so the
thin strokes at the border are not cut off).

Requires the optional `train` extra (TensorFlow / Keras).
"""
from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any

import keras


@dataclass(frozen=True)
class CnnConfig:
    filters: tuple[int, ...] = (32, 64, 128, 256)  # one 3x3 conv + 2x2 max-pool per block
    dropout: float = 0.3                            # after every block
    head_dropout: float = 0.5                       # before the classifier

    def to_dict(self) -> dict[str, Any]:
        d = asdict(self)
        d["filters"] = list(self.filters)
        return d


def build_offline_cnn(size: int, n_classes: int, config: CnnConfig = CnnConfig()) -> keras.Model:
    """Input: `image` (N, size, size, 1), white character on black. Output: class probabilities."""
    if size % (2 ** len(config.filters)):
        raise ValueError(f"image size {size} must be divisible by 2^{len(config.filters)}")
    image = keras.Input((size, size, 1), name="image")
    h = image
    for i, f in enumerate(config.filters, start=1):
        h = keras.layers.Conv2D(f, 3, padding="same", activation="relu", name=f"conv_{i}")(h)
        h = keras.layers.MaxPooling2D(2, name=f"pool_{i}")(h)
        h = keras.layers.Dropout(config.dropout, name=f"dropout_{i}")(h)
    h = keras.layers.Flatten(name="flatten")(h)
    h = keras.layers.Dropout(config.head_dropout, name="head_dropout")(h)
    probs = keras.layers.Dense(n_classes, activation="softmax", name="class_probs")(h)
    return keras.Model({"image": image}, probs, name="offline_cnn")
