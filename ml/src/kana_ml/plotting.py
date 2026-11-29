"""Trajectory plots for checking data quality (requires the optional `qc` extra: matplotlib)."""
from __future__ import annotations

import random
from pathlib import Path
from typing import Any

import matplotlib

matplotlib.use("Agg")  # files only, no window
import matplotlib.pyplot as plt  # noqa: E402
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
