"""Regular DEM raster in the local UTM zone, written as a Float32 GeoTIFF for QGIS and GDAL.

Input heights must already be above mean sea level. Conversion happens in geoid.py.
"""
from __future__ import annotations

import math

import numpy as np

MAX_CELLS = 4_000_000
NODATA = -9999.0
VERTICAL_DATUM = "EGM96 mean sea level"


def utm_epsg(lon: float, lat: float) -> int:
    """WGS 84 / UTM EPSG code for a position. 326xx in the north, 327xx in the south. Kitwe gives 32735."""
    zone = int(math.floor((lon + 180.0) / 6.0)) + 1
    return (32600 if lat >= 0 else 32700) + zone


def build_raster(lons, lats, heights_msl, spacing_m: float) -> dict:
    """Interpolates scattered points onto a regular raster in UTM metres. Rows run north to south."""
    from pyproj import Transformer
    from scipy.interpolate import LinearNDInterpolator

    if not spacing_m > 0:
        raise ValueError("The cell size must be greater than zero.")

    lons = np.asarray(lons, dtype=float)
    lats = np.asarray(lats, dtype=float)
    heights = np.asarray(heights_msl, dtype=float)

    good = np.isfinite(lons) & np.isfinite(lats) & np.isfinite(heights)
    lons, lats, heights = lons[good], lats[good], heights[good]

    if lons.size < 3:
        raise ValueError("At least three valid points are needed to build a DEM.")

    epsg = utm_epsg(float(lons.mean()), float(lats.mean()))
    to_utm = Transformer.from_crs("EPSG:4326", f"EPSG:{epsg}", always_xy=True)
    x, y = to_utm.transform(lons, lats)
    x = np.asarray(x, dtype=float)
    y = np.asarray(y, dtype=float)

    s = float(spacing_m)
    west = math.floor(x.min() / s) * s
    north = math.ceil(y.max() / s) * s
    cols = int(math.ceil((x.max() - west) / s)) + 1
    rows = int(math.ceil((north - y.min()) / s)) + 1

    if rows * cols > MAX_CELLS:
        raise ValueError(
            f"The raster would have {rows * cols:,} cells; the limit is {MAX_CELLS:,}. "
            "Use a coarser cell size or a smaller boundary."
        )

    xs = west + (np.arange(cols) + 0.5) * s
    ys = north - (np.arange(rows) + 0.5) * s
    grid_x, grid_y = np.meshgrid(xs, ys)

    try:
        interpolator = LinearNDInterpolator(np.column_stack([x, y]), heights, fill_value=np.nan)
        surface = interpolator(grid_x, grid_y)
    except Exception as error:
        raise ValueError("The points lie on one line, so a surface cannot be built.") from error

    surface = np.where(np.isfinite(surface), surface, NODATA).astype("float32")
    cells_with_data = int(np.count_nonzero(surface != NODATA))

    if cells_with_data == 0:
        raise ValueError("No cells could be interpolated. Check the points.")

    return {
        "surface": surface,
        "rows": rows,
        "cols": cols,
        "west": west,
        "north": north,
        "spacing_m": s,
        "epsg": epsg,
        "cells_with_data": cells_with_data,
    }


def to_geotiff_bytes(result: dict) -> bytes:
    """A Float32 GeoTIFF with its CRS, cell origin, cell size and nodata value inside the file."""
    from rasterio.crs import CRS
    from rasterio.io import MemoryFile
    from rasterio.transform import from_origin

    transform = from_origin(result["west"], result["north"], result["spacing_m"], result["spacing_m"])

    with MemoryFile() as memory:
        with memory.open(
            driver="GTiff",
            height=result["rows"],
            width=result["cols"],
            count=1,
            dtype="float32",
            crs=CRS.from_epsg(result["epsg"]),
            transform=transform,
            nodata=NODATA,
            compress="deflate",
            tiled=True,
            blockxsize=256,
            blockysize=256,
        ) as dataset:
            dataset.write(result["surface"], 1)
            dataset.update_tags(
                units="metre",
                vertical_datum=VERTICAL_DATUM,
                source="Interpolated from terrain sample points",
            )

        return memory.read()