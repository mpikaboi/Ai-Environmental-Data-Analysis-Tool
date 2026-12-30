"""Copernicus GLO-30 elevation reader.

Reads only the raster blocks under the boundary, straight from the public bucket over HTTP.
"""
from __future__ import annotations

import math

import numpy as np

BUCKET_URL = "https://copernicus-dem-30m.s3.amazonaws.com"
EARTH_RADIUS_M = 6371008.8
MAX_NODES = 1_000_000
MIN_VALID_M = -500.0
MAX_VALID_M = 9000.0


def tile_name(lat_floor: int, lon_floor: int) -> str:
    """Tile name for the 1° tile whose south-west corner is (lat_floor, lon_floor)."""
    lat_part = f"{'N' if lat_floor >= 0 else 'S'}{abs(lat_floor):02d}_00"
    lon_part = f"{'E' if lon_floor >= 0 else 'W'}{abs(lon_floor):03d}_00"
    return f"Copernicus_DSM_COG_10_{lat_part}_{lon_part}_DEM"


def tile_url(lat_floor: int, lon_floor: int) -> str:
    name = tile_name(lat_floor, lon_floor)
    return f"{BUCKET_URL}/{name}/{name}.tif"


def _layout(ring: list[tuple[float, float]], spacing: float):
    """Local metre layout, the same as frontend/lib/demGrid.ts."""
    lat0 = sum(lat for _, lat in ring) / len(ring)
    ky = math.pi / 180 * EARTH_RADIUS_M
    kx = math.cos(math.radians(lat0)) * ky
    xy = np.array([[lon * kx, lat * ky] for lon, lat in ring], dtype=float)
    min_x, min_y = xy.min(axis=0)
    max_x, max_y = xy.max(axis=0)
    cols = int(math.floor((max_x - min_x) / spacing)) + 1
    rows = int(math.floor((max_y - min_y) / spacing)) + 1
    return kx, ky, xy, float(min_x), float(min_y), rows, cols


def _pixel_indexes(src, lons: np.ndarray, lats: np.ndarray):
    """Row and column of each lon/lat in the raster, computed from the affine transform.

    Works on whole arrays, so it does not depend on the return type of rasterio's index().
    """
    inverse = ~src.transform
    x = np.asarray(lons, dtype=float)
    y = np.asarray(lats, dtype=float)
    cols = np.floor(inverse.a * x + inverse.b * y + inverse.c).astype(np.int64)
    rows = np.floor(inverse.d * x + inverse.e * y + inverse.f).astype(np.int64)
    return rows, cols


def _sample(lons: np.ndarray, lats: np.ndarray, notes: list[str]) -> np.ndarray:
    """Height at each (lon, lat). NaN where no tile or no data exists."""
    import rasterio
    from rasterio.errors import RasterioIOError
    from rasterio.windows import Window

    values = np.full(len(lons), np.nan)
    tiles = np.column_stack([np.floor(lats), np.floor(lons)]).astype(int)
    unique_tiles, inverse = np.unique(tiles, axis=0, return_inverse=True)
    inverse = np.ravel(inverse)

    for number, (lat_floor, lon_floor) in enumerate(unique_tiles):
        lat_floor, lon_floor = int(lat_floor), int(lon_floor)
        members = np.nonzero(inverse == number)[0]
        name = tile_name(lat_floor, lon_floor)

        try:
            with rasterio.open(f"/vsicurl/{tile_url(lat_floor, lon_floor)}") as src:
                rows, cols = _pixel_indexes(src, lons[members], lats[members])

                inside = (rows >= 0) & (rows < src.height) & (cols >= 0) & (cols < src.width)
                if not inside.any():
                    continue

                r_idx = rows[inside]
                c_idx = cols[inside]
                r0, c0 = int(r_idx.min()), int(c_idx.min())
                height = int(r_idx.max()) - r0 + 1
                width = int(c_idx.max()) - c0 + 1

                block = src.read(1, window=Window(c0, r0, width, height)).astype(float)
                if src.nodata is not None:
                    block[block == src.nodata] = np.nan

                values[members[inside]] = block[r_idx - r0, c_idx - c0]

        except RasterioIOError:
            notes.append(f"{name}: tile not available (ocean or outside coverage).")

    return values


def build_grid(ring: list[list[float]], spacing: float) -> dict:
    """Elevation grid for a boundary. Rows run south to north, columns west to east."""
    from skimage.draw import polygon2mask

    if len(ring) < 3:
        raise ValueError("The boundary needs at least three corners.")

    corners = [(float(lon), float(lat)) for lon, lat in ring]
    kx, ky, xy, min_x, min_y, rows, cols = _layout(corners, spacing)

    if rows * cols > MAX_NODES:
        raise ValueError(
            f"This grid would have {rows * cols:,} points; the limit is {MAX_NODES:,}. "
            "Use a coarser spacing or a smaller boundary."
        )

    polygon_rc = np.column_stack([(xy[:, 1] - min_y) / spacing, (xy[:, 0] - min_x) / spacing])
    inside = polygon2mask((rows, cols), polygon_rc)
    idx_r, idx_c = np.nonzero(inside)

    if len(idx_r) == 0:
        raise ValueError("The boundary is too small for this spacing. Choose a finer spacing or a larger boundary.")

    notes: list[str] = []
    lons = (min_x + idx_c * spacing) / kx
    lats = (min_y + idx_r * spacing) / ky
    values = _sample(lons, lats, notes)

    good = np.isfinite(values) & (values >= MIN_VALID_M) & (values <= MAX_VALID_M)

    elev = np.full((rows, cols), np.nan)
    elev[idx_r[good], idx_c[good]] = values[good]

    valid = elev[np.isfinite(elev)]
    if valid.size == 0:
        raise ValueError(
            "No elevation data was found inside the boundary. The area may be ocean or outside Copernicus coverage."
        )

    return {
        "spacing_m": spacing,
        "rows": rows,
        "cols": cols,
        "xDistances": [round(c * spacing, 2) for c in range(cols)],
        "yDistances": [round(r * spacing, 2) for r in range(rows)],
        "elevations": [
            [None if not np.isfinite(v) else round(float(v), 2) for v in row] for row in elev
        ],
        "pointsWithData": int(valid.size),
        "minElevation": round(float(valid.min()), 2),
        "maxElevation": round(float(valid.max()), 2),
        "meanElevation": round(float(valid.mean()), 2),
        "notes": notes,
    }