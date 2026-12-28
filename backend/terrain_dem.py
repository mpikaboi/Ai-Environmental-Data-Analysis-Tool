"""Topographic layers (hillshade and contour lines) from an elevation grid.

Grid layout, as produced by frontend/lib/demGrid.ts:
  z[row][col] in metres, row 0 = south edge, row increases northwards,
  col 0 = west edge, col increases eastwards. None = outside the boundary.
"""
from __future__ import annotations

import math

import numpy as np

MAX_CELLS = 1_000_000
MAJOR_EVERY = 5


def hillshade(z: np.ndarray, cell: float, azimuth: float = 315.0, altitude: float = 45.0) -> np.ndarray:
    """Relief shading from 0 (dark) to 1 (bright). NaN where the grid has no data."""
    gy, gx = np.gradient(z, cell)  # gy: change northwards (rows), gx: change eastwards (columns)

    theta = math.radians(azimuth)
    alpha = math.radians(altitude)
    lx = math.sin(theta) * math.cos(alpha)
    ly = math.cos(theta) * math.cos(alpha)
    lz = math.sin(alpha)

    norm = np.sqrt(gx * gx + gy * gy + 1.0)
    shade = (-gx * lx - gy * ly + lz) / norm
    return np.clip(shade, 0.0, 1.0)


def contour_interval(low: float, high: float) -> float:
    """A readable interval (1, 2, 2.5, 5 or 10 times a power of ten) giving about 12 lines."""
    span = max(high - low, 1e-9)
    magnitude = 10 ** math.floor(math.log10(span / 12))
    for step in (1, 2, 2.5, 5, 10):
        if step * magnitude >= span / 12:
            return step * magnitude
    return 10 * magnitude


def contour_lines(z: np.ndarray, interval: float) -> list[dict]:
    """Contour polylines. Each point is [col, row] in grid positions (fractional allowed)."""
    from skimage import measure

    low, high = float(np.nanmin(z)), float(np.nanmax(z))
    first = math.floor(low / interval)
    last = math.ceil(high / interval)

    lines = []
    for k in range(first, last + 1):
        level = k * interval
        for path in measure.find_contours(z, level):
            if len(path) < 2:
                continue
            lines.append({
                "level": round(level, 6),
                "major": k % MAJOR_EVERY == 0,
                "points": [[float(c), float(r)] for r, c in path],
            })
    return lines


def render(z_list: list[list[float | None]], cell: float) -> dict:
    z = np.array(
        [[np.nan if value is None else float(value) for value in row] for row in z_list],
        dtype=float,
    )

    if z.ndim != 2 or z.shape[0] < 3 or z.shape[1] < 3:
        raise ValueError("The elevation grid must be at least 3 x 3.")
    if z.size > MAX_CELLS:
        raise ValueError(f"The grid has {z.size:,} points; the limit is {MAX_CELLS:,}.")
    if not np.isfinite(z).any():
        raise ValueError("The grid has no heights inside the boundary.")

    low, high = float(np.nanmin(z)), float(np.nanmax(z))
    interval = contour_interval(low, high)
    shade = hillshade(z, cell)

    return {
        "hillshade": [[None if not math.isfinite(v) else round(float(v), 3) for v in row] for row in shade],
        "contours": contour_lines(z, interval),
        "contour_interval_m": interval,
        "major_every": MAJOR_EVERY,
        "min_m": round(low, 2),
        "max_m": round(high, 2),
        "relief_m": round(high - low, 2),
        "cell_m": cell,
    }