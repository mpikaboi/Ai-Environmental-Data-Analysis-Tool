"""
Raw file formats for saved chart layers.

  .grd   Golden Software Surfer ASCII grid (first line DSAA)
  .asc   ESRI ASCII grid, read by ArcGIS and QGIS as a DEM (square cells only)
  .dat   Points: a header line, then X Y Z LABEL separated by spaces
  .csv   The same points separated by commas
  .json  A whole chart as drawn: the Plotly figure, read back exactly

Points with no Z value (a plain 2D scatter) are saved with a blank Z, not an invented one.
"""

from __future__ import annotations

import json
import math

import numpy as np

BLANK = 1.70141e38  # Surfer's "no data" value
NODATA = -9999      # ESRI ASCII "no data" value

GRID_FORMATS = {"grd": "text/plain", "asc": "text/plain"}
POINT_FORMATS = {"dat": "text/plain", "csv": "text/csv"}
FIGURE_FORMATS = {"json": "application/json"}


def _grid_array(z) -> np.ndarray:
    grid = np.array([[np.nan if v is None else float(v) for v in row] for row in z], dtype=float)

    if grid.ndim != 2 or grid.size == 0:
        raise ValueError("The grid is empty.")

    if not np.isfinite(grid).any():
        raise ValueError("The grid has no values to save.")

    return grid


def write_grd(xs, ys, z) -> bytes:
    """Surfer ASCII grid. Rows run from the lowest Y upward, as Surfer expects."""
    grid = _grid_array(z)
    ny, nx = grid.shape
    finite = grid[np.isfinite(grid)]

    lines = [
        "DSAA",
        f"{nx} {ny}",
        f"{min(xs):.10g} {max(xs):.10g}",
        f"{min(ys):.10g} {max(ys):.10g}",
        f"{finite.min():.10g} {finite.max():.10g}",
    ]

    for row in grid:
        lines.append(" ".join(f"{v:.8g}" if np.isfinite(v) else f"{BLANK:g}" for v in row))

    return ("\n".join(lines) + "\n").encode("ascii")


def write_asc(xs, ys, z) -> bytes:
    """ESRI ASCII grid. Rows run from the north (top) down, as ESRI expects."""
    grid = _grid_array(z)
    ny, nx = grid.shape
    dx = float(xs[1] - xs[0]) if nx > 1 else 0.0
    dy = float(ys[1] - ys[0]) if ny > 1 else 0.0

    if dx <= 0 or abs(dx - dy) > 1e-9 * max(dx, 1.0):
        raise ValueError("ESRI ASCII grids need square cells. Save this surface as .grd instead.")

    lines = [
        f"ncols {nx}",
        f"nrows {ny}",
        f"xllcorner {min(xs) - dx / 2:.10g}",
        f"yllcorner {min(ys) - dy / 2:.10g}",
        f"cellsize {dx:.10g}",
        f"NODATA_value {NODATA}",
    ]

    for row in grid[::-1]:
        lines.append(" ".join(f"{v:.8g}" if np.isfinite(v) else str(NODATA) for v in row))

    return ("\n".join(lines) + "\n").encode("ascii")


def read_grd(raw: bytes):
    lines = raw.decode("ascii").splitlines()

    if not lines or lines[0].strip() != "DSAA":
        raise ValueError("This is not a Surfer ASCII grid (.grd).")

    nx, ny = (int(v) for v in lines[1].split())
    x0, x1 = (float(v) for v in lines[2].split())
    y0, y1 = (float(v) for v in lines[3].split())
    values = np.array(" ".join(lines[5:]).split(), dtype=float)

    if values.size != nx * ny:
        raise ValueError(f"The grid should hold {nx * ny} values but holds {values.size}.")

    z = values.reshape(ny, nx)
    z[z >= 1e37] = np.nan
    return np.linspace(x0, x1, nx), np.linspace(y0, y1, ny), z


def read_asc(raw: bytes):
    lines = raw.decode("ascii").splitlines()
    header = {parts[0].lower(): parts[1] for parts in (line.split() for line in lines[:6])}

    nx, ny = int(header["ncols"]), int(header["nrows"])
    cell = float(header["cellsize"])
    nodata = float(header.get("nodata_value", NODATA))
    x0 = float(header["xllcorner"]) + cell / 2
    y0 = float(header["yllcorner"]) + cell / 2

    values = np.array(" ".join(lines[6:]).split(), dtype=float)

    if values.size != nx * ny:
        raise ValueError(f"The grid should hold {nx * ny} values but holds {values.size}.")

    z = values.reshape(ny, nx)[::-1].copy()
    z[z == nodata] = np.nan
    return x0 + cell * np.arange(nx), y0 + cell * np.arange(ny), z


def write_points(points: list[dict], fmt: str) -> bytes:
    sep = " " if fmt == "dat" else ","
    lines = [sep.join(["X", "Y", "Z", "LABEL"])]

    for point in points:
        z = point.get("z")
        z_text = "" if z is None or not math.isfinite(float(z)) else f"{float(z):.10g}"
        label = "_".join(str(point.get("label") or "").split()).replace(",", ";")
        lines.append(sep.join([f"{point['x']:.10g}", f"{point['y']:.10g}", z_text, label]))

    return ("\n".join(lines) + "\n").encode("utf-8")


def read_points(raw: bytes, fmt: str) -> list[dict]:
    rows = [line for line in raw.decode("utf-8").splitlines()[1:] if line.strip()]
    points = []

    for line in rows:
        parts = line.split() if fmt == "dat" else line.split(",")

        if len(parts) < 2:
            raise ValueError("A point row needs X and Y.")

        z = float(parts[2]) if len(parts) > 2 and parts[2].strip() != "" else None
        points.append({
            "x": float(parts[0]),
            "y": float(parts[1]),
            "z": z,
            "label": parts[3] if len(parts) > 3 else "",
        })

    return points


def write_figure(figure: dict) -> bytes:
    """The whole chart as Plotly JSON, exactly as it was drawn."""
    return json.dumps(figure, separators=(",", ":")).encode("utf-8")


def read_figure(raw: bytes) -> dict:
    return json.loads(raw.decode("utf-8"))


def grid_json(xs, ys, z) -> dict:
    """The grid as plain lists, with blanks as null, for the browser."""
    return {
        "xs": [float(v) for v in xs],
        "ys": [float(v) for v in ys],
        "z": [[float(v) if np.isfinite(v) else None for v in row] for row in z],
    }