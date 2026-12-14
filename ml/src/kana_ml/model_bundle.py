"""Trained models as small NumPy files for the app server (no TensorFlow needed there).

The Raspberry Pi running the app cannot comfortably run TensorFlow, so a trained model
(the online BiLSTM or the offline CNN) is exported to one `.npz` file: its weights plus a
JSON description (model type, class set, preprocessing settings with fingerprint, model
version). `NumpyBiLSTM` and `NumpyCNN` run exactly the same computation as the Keras
models with NumPy only; tests check that both give the same probabilities.

Export (on a computer with the `train` extra):
    python -m kana_ml.model_bundle <experiment dir> --out online_bilstm.npz
    python -m kana_ml.model_bundle <experiment dir> --out offline_cnn.npz

The file holds model weights only, no samples, but it is still kept out of git like
every other training result; it is copied to the server by hand (see docs/wdrozenie.md).
"""
from __future__ import annotations

import argparse
import hashlib
import json
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np

BUNDLE_FORMAT = "kana-bundle-v1"


def _sigmoid(x: np.ndarray) -> np.ndarray:
    return 1.0 / (1.0 + np.exp(-x))


@dataclass(frozen=True)
class _LSTM:
    kernel: np.ndarray            # (n_in, 4u), gates in Keras order: input, forget, cell, output
    recurrent: np.ndarray         # (u, 4u)
    bias: np.ndarray              # (4u,)

    def run(self, x: np.ndarray) -> np.ndarray:
        """Outputs (n, u) for an input sequence (n, n_in) without padding."""
        u = self.recurrent.shape[0]
        projected = x @ self.kernel + self.bias        # the input part of all steps at once
        h = np.zeros(u, dtype=x.dtype)
        c = np.zeros(u, dtype=x.dtype)
        out = np.empty((len(x), u), dtype=x.dtype)
        for t in range(len(x)):
            z = projected[t] + h @ self.recurrent
            i, f, g, o = _sigmoid(z[:u]), _sigmoid(z[u:2 * u]), np.tanh(z[2 * u:3 * u]), _sigmoid(z[3 * u:])
            c = f * c + i * g
            h = o * np.tanh(c)
            out[t] = h
        return out


class NumpyBiLSTM:
    """Forward pass of `kana_ml.online_model.build_online_bilstm` (dropout is inactive at inference)."""

    def __init__(self, layers: list[tuple[_LSTM, _LSTM]], dense_kernel: np.ndarray, dense_bias: np.ndarray,
                 meta: dict[str, Any]):
        self.layers, self.dense_kernel, self.dense_bias, self.meta = layers, dense_kernel, dense_bias, meta

    @classmethod
    def load(cls, path: str | Path) -> NumpyBiLSTM:
        data, meta = _open(path, "online_bilstm")
        with data:
            layers = [tuple(_LSTM(*(data[f"l{i}_{d}_{w}"] for w in ("kernel", "recurrent", "bias")))
                            for d in ("fw", "bw")) for i in range(meta["layers"])]
            return cls(layers, data["dense_kernel"], data["dense_bias"], meta)

    def predict_proba(self, sequence: np.ndarray) -> np.ndarray:
        """Class probabilities for one feature sequence (n, n_features), real points only (no padding)."""
        h = sequence.astype(np.float32)
        for forward, backward in self.layers:
            h = np.concatenate([forward.run(h), backward.run(h[::-1])[::-1]], axis=1)
        logits = h.mean(axis=0) @ self.dense_kernel + self.dense_bias
        e = np.exp(logits - logits.max())
        return e / e.sum()


class NumpyCNN:
    """Forward pass of `kana_ml.offline_model.build_offline_cnn` (dropout is inactive at inference)."""

    def __init__(self, convs: list[tuple[np.ndarray, np.ndarray]], dense_kernel: np.ndarray,
                 dense_bias: np.ndarray, meta: dict[str, Any]):
        self.convs, self.dense_kernel, self.dense_bias, self.meta = convs, dense_kernel, dense_bias, meta

    @classmethod
    def load(cls, path: str | Path) -> NumpyCNN:
        data, meta = _open(path, "offline_cnn")
        with data:
            convs = [(data[f"conv{i}_kernel"], data[f"conv{i}_bias"]) for i in range(meta["conv_layers"])]
            return cls(convs, data["dense_kernel"], data["dense_bias"], meta)

    def predict_proba(self, image: np.ndarray) -> np.ndarray:
        """Class probabilities for one image (size, size) or (size, size, 1)."""
        h = image.astype(np.float32).reshape(image.shape[0], image.shape[1], -1)
        for kernel, bias in self.convs:
            h = _maxpool2(np.maximum(_conv3x3_same(h, kernel) + bias, 0.0))
        logits = h.reshape(-1) @ self.dense_kernel + self.dense_bias   # channels-last, as keras Flatten
        e = np.exp(logits - logits.max())
        return e / e.sum()


def _conv3x3_same(x: np.ndarray, kernel: np.ndarray) -> np.ndarray:
    """Keras Conv2D(3, padding='same', stride 1): x (H, W, C), kernel (3, 3, C, F) -> (H, W, F)."""
    kh, kw, c, f = kernel.shape
    padded = np.pad(x, ((kh // 2, kh // 2), (kw // 2, kw // 2), (0, 0)))
    windows = np.lib.stride_tricks.sliding_window_view(padded, (kh, kw), axis=(0, 1))  # (H, W, C, kh, kw)
    cols = windows.transpose(0, 1, 3, 4, 2).reshape(x.shape[0] * x.shape[1], kh * kw * c)
    return (cols @ kernel.reshape(kh * kw * c, f)).reshape(x.shape[0], x.shape[1], f)


def _maxpool2(x: np.ndarray) -> np.ndarray:
    """Keras MaxPooling2D(2) with 'valid' padding: odd trailing rows/columns are dropped."""
    h, w = x.shape[0] // 2 * 2, x.shape[1] // 2 * 2
    return x[:h, :w].reshape(h // 2, 2, w // 2, 2, -1).max(axis=(1, 3))


def _open(path: str | Path, model: str | None = None) -> tuple[Any, dict[str, Any]]:
    data = np.load(path, allow_pickle=False)
    meta = json.loads(str(data["meta"]))
    if meta.get("format") != BUNDLE_FORMAT:
        data.close()
        raise ValueError(f"{path} is not a {BUNDLE_FORMAT} model file")
    if model is not None and meta.get("model") != model:
        data.close()
        raise ValueError(f"{path} holds a {meta.get('model')!r} model, expected {model!r}")
    return data, meta


BUNDLE_MODELS = {"online_bilstm": NumpyBiLSTM, "offline_cnn": NumpyCNN}


def load_bundle(path: str | Path) -> NumpyBiLSTM | NumpyCNN:
    """Load a model file of either type (the type is stored in the file)."""
    data, meta = _open(path)
    data.close()
    if meta.get("model") not in BUNDLE_MODELS:
        raise ValueError(f"{path} holds an unknown model type {meta.get('model')!r}")
    return BUNDLE_MODELS[meta["model"]].load(path)


def export_bundle(exp_dir: str | Path, out: str | Path, model_version: str | None = None) -> Path:
    """Write the model of a finished experiment (online BiLSTM or offline CNN) as a NumPy bundle (needs Keras)."""
    import keras

    import kana_ml.online_model  # noqa: F401  (registers the custom layer for loading)
    from kana_ml.class_set import load_class_set

    exp_dir, out = Path(exp_dir), Path(out)
    config = json.loads((exp_dir / "config.json").read_text(encoding="utf-8"))
    kind = config.get("model")
    if kind not in BUNDLE_MODELS:
        raise ValueError(f"only {', '.join(BUNDLE_MODELS)} experiments can be exported, got {kind!r}")
    model = keras.models.load_model(exp_dir / "model.keras")
    arrays, structure = (_bilstm_arrays if kind == "online_bilstm" else _cnn_arrays)(model)
    arrays["dense_kernel"], arrays["dense_bias"] = model.get_layer("class_probs").get_weights()

    class_set = load_class_set()
    digest = hashlib.sha256(b"".join(a.tobytes() for _, a in sorted(arrays.items()))).hexdigest()[:8]
    meta = {
        "format": BUNDLE_FORMAT,
        "model": kind,
        "model_version": model_version or f"{kind}-{exp_dir.name}-{digest}",
        **structure,
        "preprocessing": config["preprocessing"],
        "class_set_version": class_set.version,
        "characters": [c.character for c in class_set.classes],
        "experiment": exp_dir.name,
        "dataset_fingerprint": config.get("manifest", {}).get("dataset_fingerprint"),
        "label_source": config.get("manifest", {}).get("label_source"),
        "exported_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
    }
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open("wb") as f:
        np.savez_compressed(f, meta=np.array(json.dumps(meta, ensure_ascii=False)), **arrays)
    return out


def _numbered_layers(model: Any, prefix: str) -> list[Any]:
    layers = []
    while True:
        try:
            layers.append(model.get_layer(f"{prefix}_{len(layers) + 1}"))
        except ValueError:
            return layers


def _bilstm_arrays(model: Any) -> tuple[dict[str, np.ndarray], dict[str, Any]]:
    arrays = {}
    layers = _numbered_layers(model, "bilstm")
    for i, layer in enumerate(layers):
        for direction, sub in (("fw", layer.forward_layer), ("bw", layer.backward_layer)):
            kernel, recurrent, bias = sub.get_weights()
            arrays[f"l{i}_{direction}_kernel"] = kernel
            arrays[f"l{i}_{direction}_recurrent"] = recurrent
            arrays[f"l{i}_{direction}_bias"] = bias
    return arrays, {"layers": len(layers)}


def _cnn_arrays(model: Any) -> tuple[dict[str, np.ndarray], dict[str, Any]]:
    arrays = {}
    convs = _numbered_layers(model, "conv")
    for i, layer in enumerate(convs):
        arrays[f"conv{i}_kernel"], arrays[f"conv{i}_bias"] = layer.get_weights()
    return arrays, {"conv_layers": len(convs)}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("experiment", help="experiment directory written by kana_ml.train_online or train_offline")
    parser.add_argument("--out", required=True, help="where to write the .npz model file")
    parser.add_argument("--model-version", help="name stored with every prediction (default: from the experiment)")
    args = parser.parse_args(argv)
    path = export_bundle(args.experiment, args.out, args.model_version)
    meta = load_bundle(path).meta
    print(f"saved {path} ({path.stat().st_size / 1024:.0f} KiB), model_version={meta['model_version']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
