"""Trained online model as a small NumPy file for the app server (no TensorFlow needed there).

The Raspberry Pi running the app cannot comfortably run TensorFlow, so the trained
BiLSTM is exported to one `.npz` file: its weights plus a JSON description (class set,
preprocessing settings with fingerprint, model version). `NumpyBiLSTM` runs exactly the
same computation as the Keras model with NumPy only; a test checks that both give the
same probabilities.

Export (on a computer with the `train` extra):
    python -m kana_ml.model_bundle <experiment dir> --out online_bilstm.npz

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
        with np.load(path, allow_pickle=False) as data:
            meta = json.loads(str(data["meta"]))
            if meta.get("format") != BUNDLE_FORMAT:
                raise ValueError(f"{path} is not a {BUNDLE_FORMAT} model file")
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


def export_bundle(exp_dir: str | Path, out: str | Path, model_version: str | None = None) -> Path:
    """Write the BiLSTM of a finished experiment as a NumPy bundle (needs Keras)."""
    import keras

    import kana_ml.online_model  # noqa: F401  (registers the custom layer for loading)
    from kana_ml.class_set import load_class_set

    exp_dir, out = Path(exp_dir), Path(out)
    config = json.loads((exp_dir / "config.json").read_text(encoding="utf-8"))
    if config.get("model") != "online_bilstm":
        raise ValueError(f"only online_bilstm experiments can be exported, got {config.get('model')!r}")
    model = keras.models.load_model(exp_dir / "model.keras")
    arrays: dict[str, np.ndarray] = {}
    n_layers = 0
    while True:
        try:
            layer = model.get_layer(f"bilstm_{n_layers + 1}")
        except ValueError:
            break
        for direction, sub in (("fw", layer.forward_layer), ("bw", layer.backward_layer)):
            kernel, recurrent, bias = sub.get_weights()
            arrays[f"l{n_layers}_{direction}_kernel"] = kernel
            arrays[f"l{n_layers}_{direction}_recurrent"] = recurrent
            arrays[f"l{n_layers}_{direction}_bias"] = bias
        n_layers += 1
    arrays["dense_kernel"], arrays["dense_bias"] = model.get_layer("class_probs").get_weights()

    class_set = load_class_set()
    digest = hashlib.sha256(b"".join(a.tobytes() for _, a in sorted(arrays.items()))).hexdigest()[:8]
    meta = {
        "format": BUNDLE_FORMAT,
        "model": "online_bilstm",
        "model_version": model_version or f"online_bilstm-{exp_dir.name}-{digest}",
        "layers": n_layers,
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


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("experiment", help="experiment directory written by kana_ml.train_online")
    parser.add_argument("--out", required=True, help="where to write the .npz model file")
    parser.add_argument("--model-version", help="name stored with every prediction (default: from the experiment)")
    args = parser.parse_args(argv)
    path = export_bundle(args.experiment, args.out, args.model_version)
    meta = NumpyBiLSTM.load(path).meta
    print(f"saved {path} ({path.stat().st_size / 1024:.0f} KiB), model_version={meta['model_version']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
