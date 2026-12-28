"""
Surface drainage for a DEM grid: sink filling, flow accumulation, streams and catchment.

The standard steps run in WhiteboxTools through the `whitebox` Python package. The catchment
and stream lines are traced with NumPy from the filled grid.

Grid convention: arrays are [row, col], row 0 = south, col 0 = west, cell size in metres.
"""

from __future__ import annotations

import math
import os
import tempfile
from collections import deque

import numpy as np

NODATA = -9999.0
MAX_SEGMENTS = 20000
NEIGHBOURS = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]
HEADER_KEYS = {"ncols", "nrows", "xllcorner", "yllcorner", "xllcenter", "yllcenter", "cellsize", "nodata_value"}


def write_asc(path: str, grid: np.ndarray, cell: float) -> None:
    """Writes an ESRI ASCII grid. The file lists the north row first, as the format requires."""
    rows, cols = grid.shape
    lines = [
        f"ncols {cols}",
        f"nrows {rows}",
        "xllcorner 0",
        "yllcorner 0",
        f"cellsize {cell}",
        f"NODATA_value {NODATA:g}",
    ]
    for row in np.flipud(grid):
        lines.append(" ".join(f"{NODATA:g}" if np.isnan(value) else f"{value:.4f}" for value in row))

    with open(path, "w") as handle:
        handle.write("\n".join(lines) + "\n")


def read_asc(path: str) -> np.ndarray:
    """Reads an ESRI ASCII grid into [row, col] with row 0 = south and NaN for no data."""
    with open(path) as handle:
        lines = handle.read().splitlines()

    header: dict[str, str] = {}
    index = 0

    while index < len(lines):
        parts = lines[index].split()
        if len(parts) == 2 and parts[0].lower() in HEADER_KEYS:
            header[parts[0].lower()] = parts[1]
            index += 1
        else:
            break

    cols = int(header["ncols"])
    rows = int(header["nrows"])
    nodata = float(header.get("nodata_value", NODATA))

    values = np.array(" ".join(lines[index:]).split(), dtype=float).reshape(rows, cols)
    values[values == nodata] = np.nan
    return np.flipud(values)


def downstream_map(dem: np.ndarray) -> np.ndarray:
    """For each cell, the index of the neighbour it drains to (steepest descent), or -1."""
    rows, cols = dem.shape
    down = np.full(rows * cols, -1, dtype=np.int64)

    for r in range(rows):
        for c in range(cols):
            z = dem[r, c]
            if np.isnan(z):
                continue

            best_slope = 0.0
            target = -1

            for dr, dc in NEIGHBOURS:
                nr, nc = r + dr, c + dc
                if 0 <= nr < rows and 0 <= nc < cols and not np.isnan(dem[nr, nc]):
                    slope = (z - dem[nr, nc]) / math.hypot(dr, dc)
                    if slope > best_slope:
                        best_slope = slope
                        target = nr * cols + nc

            down[r * cols + c] = target

    return down


def catchment_mask(down: np.ndarray, outlet_index: int) -> np.ndarray:
    """Every cell that drains through the outlet, including the outlet itself."""
    upstream: list[list[int]] = [[] for _ in range(len(down))]
    for index, target in enumerate(down):
        if target >= 0:
            upstream[target].append(index)

    mask = np.zeros(len(down), dtype=bool)
    mask[outlet_index] = True
    queue = deque([outlet_index])

    while queue:
        current = queue.popleft()
        for cell in upstream[current]:
            if not mask[cell]:
                mask[cell] = True
                queue.append(cell)

    return mask


def choose_outlet(filled: np.ndarray, grid: np.ndarray, outlet: tuple[int, int] | None):
    """The chosen outlet, or the lowest cell on the boundary edge (where water leaves the site)."""
    rows, cols = filled.shape

    if outlet is not None:
        r, c = outlet
        if not (0 <= r < rows and 0 <= c < cols) or np.isnan(grid[r, c]):
            raise ValueError("The outlet must be a point inside the boundary.")
        return r, c, "chosen"

    edge = np.zeros(filled.shape, dtype=bool)
    edge[0, :] = edge[-1, :] = edge[:, 0] = edge[:, -1] = True
    candidates = np.where(edge & ~np.isnan(filled), filled, np.inf)

    if np.isfinite(candidates).any():
        flat = int(np.argmin(candidates))
    else:
        flat = int(np.nanargmin(filled))

    r, c = divmod(flat, cols)
    return r, c, "automatic"


def run_surface_drainage(
    z_list: list[list[float | None]],
    cell: float,
    min_area_m2: float,
    outlet: tuple[int, int] | None = None,
) -> dict:
    try:
        from whitebox import WhiteboxTools
    except ImportError as error:
        raise ImportError("whitebox") from error

    grid = np.array(
        [[np.nan if value is None else float(value) for value in row] for row in z_list],
        dtype=float,
    )
    rows, cols = grid.shape

    if not np.isfinite(grid).any():
        raise ValueError("The grid has no elevation values to route water over.")

    threshold = max(1, math.ceil(min_area_m2 / (cell * cell)))

    with tempfile.TemporaryDirectory(prefix="drainage_") as work:
        dem_path = os.path.join(work, "dem.asc")
        filled_path = os.path.join(work, "filled.asc")
        accum_path = os.path.join(work, "accum.asc")
        streams_path = os.path.join(work, "streams.asc")

        write_asc(dem_path, grid, cell)

        wbt = WhiteboxTools()
        wbt.set_working_dir(work)
        wbt.set_verbose_mode(False)

        wbt.fill_depressions(dem_path, filled_path)
        wbt.d8_flow_accumulation(filled_path, accum_path, out_type="cells")
        wbt.extract_streams(accum_path, streams_path, threshold)

        for path in (filled_path, accum_path, streams_path):
            if not os.path.exists(path):
                raise RuntimeError("WhiteboxTools did not produce its output. Check the whitebox installation.")

        filled = read_asc(filled_path)
        is_stream = np.nan_to_num(read_asc(streams_path)) > 0

    down = downstream_map(filled)
    r, c, mode = choose_outlet(filled, grid, outlet)
    mask = catchment_mask(down, r * cols + c).reshape(rows, cols)

    stream_flat = is_stream.ravel()
    segments: list[list[list[int]]] = []
    length = 0.0

    for index in np.flatnonzero(stream_flat):
        target = int(down[index])
        if target >= 0 and stream_flat[target]:
            r1, c1 = divmod(int(index), cols)
            r2, c2 = divmod(target, cols)
            segments.append([[r1, c1], [r2, c2]])
            length += math.hypot((r2 - r1) * cell, (c2 - c1) * cell)

            if len(segments) > MAX_SEGMENTS:
                raise ValueError(
                    f"The stream network has more than {MAX_SEGMENTS:,} segments. Use a larger minimum drainage area."
                )

    cells = int(mask.sum())
    area = cells * cell * cell

    notes = [
        "Sinks were filled before water was routed, so the streams follow the filled surface.",
        "Catchment area is the area draining to the outlet, measured on the grid.",
    ]

    if not segments:
        notes.append("No stream reached the threshold. Try a smaller minimum drainage area.")

    return {
        "method": "WhiteboxTools: fill depressions, D8 flow accumulation, stream extraction. Catchment traced on D8 flow directions.",
        "cell_m": cell,
        "threshold_cells": threshold,
        "threshold_m2": threshold * cell * cell,
        "outlet": {"row": r, "col": c, "elevation": float(grid[r, c]), "mode": mode},
        "catchment": {
            "cells": cells,
            "area_m2": round(area, 1),
            "area_ha": round(area / 1e4, 3),
            "mask": mask.astype(int).tolist(),
        },
        "streams": {
            "count": len(segments),
            "length_m": round(length, 1),
            "segments": segments,
        },
        "notes": notes,
    }