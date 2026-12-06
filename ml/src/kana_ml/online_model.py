"""Online (trajectory) classifier: stacked bidirectional LSTM with masked mean pooling.

Requires the optional `train` extra (TensorFlow / Keras).
"""
from __future__ import annotations

import keras
from keras import ops


@keras.saving.register_keras_serializable(package="kana_ml")
class MaskedMean(keras.layers.Layer):
    """Average over the time axis using only real points (mask True); padding is ignored."""

    def call(self, inputs):
        values, mask = inputs
        weights = ops.expand_dims(ops.cast(mask, values.dtype), -1)
        total = ops.sum(values * weights, axis=1)
        count = ops.maximum(ops.sum(weights, axis=1), 1.0)
        return total / count

    def compute_output_shape(self, input_shape):
        values_shape, _ = input_shape
        return (values_shape[0], values_shape[2])


def build_online_bilstm(max_len: int, n_features: int, n_classes: int, units: int = 64, layers: int = 2,
                        dropout: float = 0.3) -> keras.Model:
    """Inputs: `points` (N, max_len, n_features) and `mask` (N, max_len, bool). Output: class probabilities."""
    points = keras.Input((max_len, n_features), name="points")
    mask = keras.Input((max_len,), dtype="bool", name="mask")
    h = points
    for i in range(layers):
        h = keras.layers.Bidirectional(keras.layers.LSTM(units, return_sequences=True), name=f"bilstm_{i + 1}")(
            h, mask=mask
        )
        h = keras.layers.Dropout(dropout, name=f"dropout_{i + 1}")(h)
    pooled = MaskedMean(name="masked_mean")([h, mask])
    probs = keras.layers.Dense(n_classes, activation="softmax", name="class_probs")(pooled)
    return keras.Model({"points": points, "mask": mask}, probs, name="online_bilstm")
