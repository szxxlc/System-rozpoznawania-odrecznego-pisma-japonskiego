"""Trajectory plots for checking data quality (requires the optional `qc` extra: matplotlib)."""
from __future__ import annotations

import random
from pathlib import Path
from typing import Any

import matplotlib

matplotlib.use("Agg")  # files only, no window
import matplotlib.pyplot as plt  # noqa: E402
import matplotlib.ticker  # noqa: E402
from matplotlib import font_manager  # noqa: E402

Record = dict[str, Any]

_JP_FONTS = ["Yu Gothic", "MS Gothic", "Meiryo", "Noto Sans CJK JP", "Noto Sans JP", "IPAexGothic", "Hiragino Sans"]


def _use_japanese_font() -> None:
    available = {f.name for f in font_manager.fontManager.ttflist}
    fallback = [f for f in _JP_FONTS if f in available]
    plt.rcParams["font.family"] = ["DejaVu Sans", *fallback]


def plot_trajectory(sample: Record, ax: plt.Axes, title: str | None = None) -> None:
    """Draw strokes in writing order: colour per stroke, number at the start, arrow for direction."""
    cmap = plt.get_cmap("tab10")
    for i, stroke in enumerate(sample["strokes"]):
        xs = [p["x"] for p in stroke["points"]]
        ys = [p["y"] for p in stroke["points"]]
        color = cmap(i % 10)
        ax.plot(xs, ys, "-", color=color, linewidth=2)
        ax.plot(xs, ys, ".", color=color, markersize=3, alpha=0.6)
        ax.annotate(str(i + 1), (xs[0], ys[0]), color=color, fontsize=9, fontweight="bold",
                    xytext=(-8, -8), textcoords="offset points")
        if len(xs) > 1:
            mid = len(xs) // 2
            ax.annotate("", xy=(xs[mid], ys[mid]), xytext=(xs[mid - 1], ys[mid - 1]),
                        arrowprops={"arrowstyle": "->", "color": color, "lw": 1.5})
    canvas = sample["canvas"]
    ax.set_xlim(0, canvas["width_css_px"])
    ax.set_ylim(canvas["height_css_px"], 0)  # canvas y grows downwards
    ax.set_aspect("equal")
    ax.set_xticks([])
    ax.set_yticks([])
    ax.set_title(title if title is not None else _default_title(sample), fontsize=9)


def _default_title(sample: Record) -> str:
    task = sample["task"]
    text = f"{task['expected_character']} · {sample['device']['pointer_type']}"
    if sample.get("inference"):
        text += f" → {sample['inference']['predicted_character']}"
    return text


def save_sample_grid(samples: list[Record], path: str | Path, n: int = 24, columns: int = 6,
                     seed: int = 0, flags: dict[str, list[str]] | None = None) -> Path:
    """Save a grid of randomly chosen samples (or all, if fewer than n). Flagged samples get a red title."""
    _use_japanese_font()
    chosen = random.Random(seed).sample(samples, k=min(n, len(samples)))
    rows = max(1, -(-len(chosen) // columns))
    fig, axes = plt.subplots(rows, columns, figsize=(columns * 2, rows * 2.2), squeeze=False)
    for ax in axes.flat:
        ax.axis("off")
    for ax, sample in zip(axes.flat, chosen):
        ax.axis("on")
        plot_trajectory(sample, ax)
        if flags and sample["sample_id"] in flags:
            ax.title.set_color("red")
    fig.tight_layout()
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(path, dpi=120)
    plt.close(fig)
    return path


# --- evaluation figures (no titles: captions are written in the report) ---------------------

_INK, _INK2, _GRID = "#191919", "#666666", "#e6e6e6"
_BLUES = ["#ffffff", "#84b9f3", "#1b64be", "#0e3d7e"]   # single-hue sequential ramp, light -> dark


def plot_confusion(confusion: Any, characters: list[str], path: str | Path, boundary: int | None = 46) -> Path:
    """Row-normalized confusion matrix; a line separates hiragana from katakana (ids < / >= boundary)."""
    import numpy as np
    from matplotlib.colors import LinearSegmentedColormap

    _use_japanese_font()
    cm = np.asarray(confusion, dtype=float)
    rows = cm.sum(axis=1, keepdims=True)
    cm = np.divide(cm, rows, out=np.zeros_like(cm), where=rows > 0)
    n = len(characters)
    fig, ax = plt.subplots(figsize=(13, 12))
    im = ax.imshow(cm, cmap=LinearSegmentedColormap.from_list("blues", _BLUES), vmin=0, vmax=1)
    ax.set_xticks(range(n), characters, fontsize=6.5, color=_INK2)
    ax.set_yticks(range(n), characters, fontsize=6.5, color=_INK2)
    if boundary is not None and 0 < boundary < n:
        ax.axhline(boundary - 0.5, color=_INK2, lw=0.8)
        ax.axvline(boundary - 0.5, color=_INK2, lw=0.8)
    ax.set_xlabel("rozpoznany znak", color=_INK)
    ax.set_ylabel("oczekiwany znak", color=_INK)
    cb = fig.colorbar(im, ax=ax, fraction=0.03, pad=0.01)
    cb.set_label("udział próbek w wierszu", color=_INK)
    fig.tight_layout()
    return _save(fig, path)


def plot_examples(samples: list[Record], y_true: Any, y_pred: Any, characters: list[str], path: str | Path,
                  n_correct: int = 8, n_wrong: int = 16, columns: int = 8, seed: int = 7) -> Path:
    """Grid of evaluated samples labelled 'expected → predicted': first correct ones, then errors.
    Micro-strokes are removed, as the model sees them."""
    import numpy as np

    from kana_ml.cleaning import drop_short_strokes

    _use_japanese_font()
    y_true, y_pred = np.asarray(y_true), np.asarray(y_pred)
    rng = np.random.default_rng(seed)
    ok, bad = np.flatnonzero(y_pred == y_true), np.flatnonzero(y_pred != y_true)
    pick = [*rng.choice(ok, min(n_correct, len(ok)), replace=False), *rng.choice(bad, min(n_wrong, len(bad)), replace=False)]
    rows = max(1, -(-len(pick) // columns))
    fig, axes = plt.subplots(rows, columns, figsize=(columns * 1.65, rows * 1.85), squeeze=False)
    for ax in axes.flat:
        ax.axis("off")
    for ax, i in zip(axes.flat, pick):
        ax.axis("on")
        for stroke in drop_short_strokes(samples[i])["strokes"]:
            ax.plot([p["x"] for p in stroke["points"]], [p["y"] for p in stroke["points"]],
                    color=_INK, lw=2, solid_capstyle="round")
        ax.invert_yaxis()
        ax.set_aspect("equal")
        ax.set_xticks([])
        ax.set_yticks([])
        for spine in ax.spines.values():
            spine.set_color(_GRID)
        mark = "✓" if y_pred[i] == y_true[i] else "✗"
        ax.set_xlabel(f"{characters[y_true[i]]} → {characters[y_pred[i]]}  {mark}", fontsize=12, color=_INK)
    fig.tight_layout()
    return _save(fig, path)


def plot_learning_curves(histories: dict[str, dict[str, list[float]]], best_epochs: dict[str, int], path: str | Path
                         ) -> Path:
    """Train and validation accuracy per epoch as two panels (a) and (b) with a shared y scale."""
    _use_japanese_font()
    colors = ["#257de0", "#f47230", "#00b894", "#f2a600"]
    fig, axes = plt.subplots(1, 2, figsize=(10, 3.6), sharey=True)
    longest = max(len(h["accuracy"]) for h in histories.values())
    for ax, key, letter in zip(axes, ("accuracy", "val_accuracy"), ("(a)", "(b)")):
        for (name, hist), color in zip(histories.items(), colors):
            values = hist[key]
            epochs = range(1, len(values) + 1)
            ax.plot(epochs, values, color=color, lw=2, label=name)
            ax.text(len(values) + 0.6, values[-1], name, color=_INK, va="center", fontsize=9)
            best = best_epochs.get(name)
            if best:
                ax.plot(best, values[best - 1], "o", ms=8, color=color, mec="white", mew=2)
        ax.text(0.0, 1.02, letter, transform=ax.transAxes, color=_INK, fontsize=11)
        ax.set_xlabel("epoka", color=_INK)
        ax.set_xlim(0, longest + 12)
        ax.grid(axis="y", color=_GRID)
        for side in ("top", "right"):
            ax.spines[side].set_visible(False)
    axes[0].set_ylabel("dokładność (top-1)", color=_INK)
    axes[0].set_ylim(0, 1)
    axes[0].legend(frameon=False, loc="upper left", fontsize=9)
    fig.tight_layout()
    return _save(fig, path)


def plot_variant_accuracy(names: list[str], accuracies: list[list[float]], path: str | Path) -> Path:
    """Top-1 accuracy of each variant: one dot per training run (seed), a vertical tick for the mean."""
    _use_japanese_font()
    fig, ax = plt.subplots(figsize=(8, 0.55 * len(names) + 1.0))
    for row, values in enumerate(accuracies):
        y = len(names) - 1 - row
        ax.plot(values, [y] * len(values), "o", ms=8, color="#257de0", mec="white", mew=2, alpha=0.9)
        mean = sum(values) / len(values)
        ax.plot([mean, mean], [y - 0.28, y + 0.28], color=_INK, lw=2)
        ax.text(mean, y + 0.32, f"{100 * mean:.1f}%".replace(".", ","), ha="center", va="bottom",
                color=_INK, fontsize=8)
    ax.set_yticks(range(len(names)), list(reversed(names)), color=_INK, fontsize=9)
    ax.set_xlim(0, 1)
    ax.set_ylim(-0.6, len(names) - 0.2)
    ax.xaxis.set_major_formatter(matplotlib.ticker.PercentFormatter(1.0, decimals=0))
    ax.set_xlabel("dokładność top-1 na zbiorze testowym", color=_INK)
    ax.grid(axis="x", color=_GRID)
    ax.set_axisbelow(True)
    for side in ("top", "right", "left"):
        ax.spines[side].set_visible(False)
    ax.tick_params(axis="y", length=0)
    fig.tight_layout()
    return _save(fig, path)


def plot_device_accuracy(devices: list[str], series: dict[str, list[float | None]], path: str | Path) -> Path:
    """Top-1 accuracy per input device for up to two models (horizontal grouped bars, value at the bar end)."""
    _use_japanese_font()
    colors = ["#257de0", "#f47230"]
    fig, ax = plt.subplots(figsize=(8, 0.9 * len(devices) + 1.0))
    height = 0.36
    for k, ((name, values), color) in enumerate(zip(series.items(), colors)):
        for i, v in enumerate(values):
            if v is None:
                continue
            y = len(devices) - 1 - i + (height / 2 + 0.01) * (1 if k == 0 else -1)
            ax.barh(y, v, height=height, color=color, edgecolor="white", linewidth=2,
                    label=name if i == 0 else None)
            ax.text(v + 0.01, y, f"{100 * v:.1f}%".replace(".", ","), va="center", color=_INK, fontsize=8)
    ax.set_yticks(range(len(devices)), list(reversed(devices)), color=_INK)
    ax.set_xlim(0, 1)
    ax.xaxis.set_major_formatter(matplotlib.ticker.PercentFormatter(1.0, decimals=0))
    ax.set_xlabel("dokładność top-1 na zbiorze testowym", color=_INK)
    ax.grid(axis="x", color=_GRID)
    ax.set_axisbelow(True)
    for side in ("top", "right", "left"):
        ax.spines[side].set_visible(False)
    ax.tick_params(axis="y", length=0)
    ax.legend(frameon=False, loc="lower right", fontsize=9)
    fig.tight_layout()
    return _save(fig, path)


def _save(fig: Any, path: str | Path) -> Path:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(path, dpi=160, bbox_inches="tight")
    plt.close(fig)
    return path
