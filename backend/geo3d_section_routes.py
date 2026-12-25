"""
Cross-section (slice) of the DEM along a straight line drawn on the 3D view.

POST /geo3d/section
  Two ways to give the line:
    * start_xy / end_xy: points in the grid's own coordinates (the Plotly 3D view uses these).
    * start / end: [lon, lat] points (the Cesium view uses these; converted with pyproj).

  The server samples the elevation at evenly spaced points along the line (bilinear
  interpolation on the grid, NaN-aware), then works out distance along the line, the slope
  between samples and summary statistics.
"""

from __future__ import annotations

import math

import numpy as np
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, model_validator

from auth import get_current_user

router = APIRouter(prefix="/geo3d", tags=["geo3d"])

MIN_SAMPLES = 2
MAX_SAMPLES = 1000


class SectionIn(BaseModel):
    xs: list[float]
    ys: list[float]
    z: list[list[float | None]]
    epsg: int = Field(default=32735, description="Coordinate system of xs and ys (used for lon/lat input)")

    # Either grid coordinates (start_xy / end_xy) or longitude/latitude (start / end).
    start_xy: list[float] | None = Field(default=None, min_length=2, max_length=2)
    end_xy: list[float] | None = Field(default=None, min_length=2, max_length=2)
    start: list[float] | None = Field(default=None, min_length=2, max_length=2)
    end: list[float] | None = Field(default=None, min_length=2, max_length=2)

    samples: int = Field(default=200, ge=MIN_SAMPLES, le=MAX_SAMPLES)

    @model_validator(mode="after")
    def _one_way_to_give_the_line(self):
        has_xy = self.start_xy is not None and self.end_xy is not None
        has_lonlat = self.start is not None and self.end is not None
        if not (has_xy or has_lonlat):
            raise ValueError("Give the section as start_xy and end_xy, or as start and end.")
        if has_lonlat and not has_xy:
            for lon, lat in (self.start, self.end):
                if not (-180 <= lon <= 180 and -90 <= lat <= 90):
                    raise ValueError("Coordinates must be [longitude, latitude] in degrees.")
        return self


def _ascending(values: np.ndarray, grid: np.ndarray, axis: int) -> tuple[np.ndarray, np.ndarray]:
    """Return values and grid sorted ascending along the given axis."""
    if values[0] > values[-1]:
        return values[::-1], np.flip(grid, axis=axis)
    return values, grid


def _bilinear(xs: np.ndarray, ys: np.ndarray, z: np.ndarray, px: np.ndarray, py: np.ndarray) -> np.ndarray:
    """Interpolate z at (px, py). NaN where the point is outside the grid or touches a missing cell."""
    inside = (px >= xs[0]) & (px <= xs[-1]) & (py >= ys[0]) & (py <= ys[-1])

    ix = np.clip(np.searchsorted(xs, px, side="right") - 1, 0, len(xs) - 2)
    iy = np.clip(np.searchsorted(ys, py, side="right") - 1, 0, len(ys) - 2)

    fx = np.clip((px - xs[ix]) / (xs[ix + 1] - xs[ix]), 0.0, 1.0)
    fy = np.clip((py - ys[iy]) / (ys[iy + 1] - ys[iy]), 0.0, 1.0)

    z00 = z[iy, ix]
    z10 = z[iy, ix + 1]
    z01 = z[iy + 1, ix]
    z11 = z[iy + 1, ix + 1]

    value = (1 - fx) * (1 - fy) * z00 + fx * (1 - fy) * z10 + (1 - fx) * fy * z01 + fx * fy * z11
    return np.where(inside, value, np.nan)


def _render_section_png(distance: np.ndarray, elevation: np.ndarray, stats: dict, crs: str) -> str | None:
    """Draw the terrain section as a PNG and return it base64-encoded. None if matplotlib is missing."""
    try:
        import base64
        import io

        import matplotlib

        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
    except ImportError:
        return None

    valid = np.isfinite(elevation)
    base = float(np.nanmin(elevation))
    unit = "m" if crs != "grid" else "grid units"

    fig, ax = plt.subplots(figsize=(8, 3.4), dpi=220)  # smaller on screen, higher resolution
    ax.fill_between(distance[valid], elevation[valid], base, color="#7fbf5a", alpha=0.45, label="Terrain")
    ax.plot(distance[valid], elevation[valid], color="#1a7a4a", linewidth=2)
    ax.annotate("A", (0, elevation[0]), textcoords="offset points", xytext=(-4, 8), color="#b8860b", fontweight="bold")
    ax.annotate("B", (distance[-1], elevation[-1]), textcoords="offset points", xytext=(-4, 8), color="#c0392b", fontweight="bold")

    ax.set_xlabel(f"Distance along section ({unit})")
    ax.set_ylabel("Elevation (m)")
    ax.set_title(
        f"Terrain section  ·  length {stats['length']} {unit}  ·  relief {stats['relief']} m  ·  "
        f"max slope {stats['max_slope_deg']}°",
        fontsize=10,
    )
    ax.grid(alpha=0.3)
    ax.set_xlim(0, float(distance[-1]) or 1)
    fig.tight_layout()

    buffer = io.BytesIO()
    fig.savefig(buffer, format="png", bbox_inches="tight")
    plt.close(fig)
    return base64.b64encode(buffer.getvalue()).decode("ascii")


def _rounded(value, digits: int = 3):
    if value is None or not math.isfinite(float(value)):
        return None
    return round(float(value), digits)


@router.post("/section")
def section_3d(body: SectionIn, user=Depends(get_current_user)):
    xs = np.asarray(body.xs, dtype=float)
    ys = np.asarray(body.ys, dtype=float)
    z = np.array(
        [[np.nan if value is None else float(value) for value in row] for row in body.z],
        dtype=float,
    )

    if len(xs) < 2 or len(ys) < 2:
        raise HTTPException(status_code=400, detail="The grid needs at least 2 X and 2 Y values.")
    if z.shape != (len(ys), len(xs)):
        raise HTTPException(status_code=400, detail="The grid size does not match the X and Y values.")

    # Ends in grid coordinates, or convert lon/lat into the grid's coordinate system.
    if body.start_xy is not None and body.end_xy is not None:
        x0, y0 = body.start_xy
        x1, y1 = body.end_xy
        crs = "grid"
    else:
        try:
            from pyproj import Transformer
        except ImportError:
            raise HTTPException(status_code=501, detail="Sections from lon/lat need pyproj. Install it with: pip install pyproj")
        try:
            to_grid = Transformer.from_crs("EPSG:4326", f"EPSG:{body.epsg}", always_xy=True)
        except Exception:
            raise HTTPException(status_code=400, detail=f"EPSG:{body.epsg} is not a known coordinate system.")
        x0, y0 = to_grid.transform(body.start[0], body.start[1])
        x1, y1 = to_grid.transform(body.end[0], body.end[1])
        crs = f"EPSG:{body.epsg}"

    if not all(math.isfinite(v) for v in (x0, y0, x1, y1)):
        raise HTTPException(status_code=400, detail="The section points could not be placed on the grid.")

    # Interpolation needs ascending axes.
    xs, z = _ascending(xs, z, axis=1)
    ys, z = _ascending(ys, z, axis=0)

    t = np.linspace(0.0, 1.0, body.samples)
    px = x0 + (x1 - x0) * t
    py = y0 + (y1 - y0) * t

    elevation = _bilinear(xs, ys, z, px, py)

    # Distance along the section, in grid units (metres for UTM).
    step_length = np.hypot(np.diff(px), np.diff(py))
    distance = np.concatenate([[0.0], np.cumsum(step_length)])
    total_length = float(distance[-1])

    valid = np.isfinite(elevation)
    if not valid.any():
        raise HTTPException(
            status_code=400,
            detail="The section does not cross the elevation model. Draw the line over the terrain.",
        )

    # Slope between neighbouring valid samples, in degrees.
    dz = np.diff(elevation)
    usable = np.isfinite(dz) & (step_length > 0)
    slope_deg = np.degrees(np.arctan2(np.abs(dz[usable]), step_length[usable]))

    valid_elevation = elevation[valid]
    stats = {
        "length": _rounded(total_length, 1),
        "min_elevation": _rounded(float(valid_elevation.min()), 2),
        "max_elevation": _rounded(float(valid_elevation.max()), 2),
        "relief": _rounded(float(valid_elevation.max() - valid_elevation.min()), 2),
        "start_elevation": _rounded(elevation[0], 2),
        "end_elevation": _rounded(elevation[-1], 2),
        "max_slope_deg": _rounded(float(slope_deg.max()), 1) if slope_deg.size else None,
        "mean_slope_deg": _rounded(float(slope_deg.mean()), 1) if slope_deg.size else None,
        "samples": body.samples,
        "missing_samples": int((~valid).sum()),
    }

    points = [
        {"distance": _rounded(d, 1), "elevation": _rounded(e, 2), "x": _rounded(x, 3), "y": _rounded(y, 3)}
        for d, e, x, y in zip(distance, elevation, px, py)
    ]

    image_png = _render_section_png(distance, elevation, stats, crs)

    return {"crs": crs, "stats": stats, "points": points, "image_png": image_png}