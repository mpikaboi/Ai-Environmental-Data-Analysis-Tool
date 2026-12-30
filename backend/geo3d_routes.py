"""
3D contours and an elevation model (DEM) for the Cesium viewer.

The grid is the one the 2D contour chart uses. Coordinates are projected (UTM by default)
and converted to longitude and latitude, which is what Cesium draws.
"""

from __future__ import annotations

import math

import numpy as np
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from auth import get_current_user

router = APIRouter(prefix="/geo3d", tags=["geo3d"])

MAX_LEVELS = 200


class SurfaceIn(BaseModel):
    xs: list[float]
    ys: list[float]
    z: list[list[float | None]]
    epsg: int = Field(default=32735, description="Coordinate system of xs and ys (UTM zone 35S by default)")
    interval: float | None = Field(default=None, description="Contour interval in Z units")


def _rounded(value: float | None, digits: int = 8):
    if value is None or not math.isfinite(value):
        return None
    return round(float(value), digits)


def _grid_list(values: np.ndarray) -> list:
    return [[_rounded(value) for value in row] for row in values]


@router.post("/surface")
def surface_3d(body: SurfaceIn, user=Depends(get_current_user)):
    try:
        import contourpy
    except ImportError:
        raise HTTPException(
            status_code=501,
            detail="3D contours need contourpy. Install it with: pip install contourpy",
        )

    try:
        from pyproj import Transformer
    except ImportError:
        raise HTTPException(
            status_code=501,
            detail="3D contours need pyproj. Install it with: pip install pyproj",
        )

    try:
        transformer = Transformer.from_crs(f"EPSG:{body.epsg}", "EPSG:4326", always_xy=True)
    except Exception:
        raise HTTPException(status_code=400, detail=f"EPSG:{body.epsg} is not a known coordinate system.")

    xs = np.asarray(body.xs, dtype=float)
    ys = np.asarray(body.ys, dtype=float)
    z = np.array(
        [[np.nan if value is None else float(value) for value in row] for row in body.z],
        dtype=float,
    )

    if z.shape != (len(ys), len(xs)):
        raise HTTPException(status_code=400, detail="The grid size does not match the X and Y values.")

    if not np.isfinite(z).any():
        raise HTTPException(status_code=400, detail="The grid has no values to draw.")

    low = float(np.nanmin(z))
    high = float(np.nanmax(z))
    span = high - low

    step = body.interval if body.interval else (span / 12 if span > 0 else 1.0)

    if step <= 0:
        raise HTTPException(status_code=400, detail="The contour interval must be greater than zero.")

    start = math.floor(low / step) * step
    end = math.ceil(high / step) * step
    levels = np.arange(start, end + step * 0.5, step)

    if len(levels) > MAX_LEVELS:
        raise HTTPException(
            status_code=400,
            detail=f"That interval would draw {len(levels):,} levels, more than {MAX_LEVELS}. Use a larger interval.",
        )

    generator = contourpy.contour_generator(xs, ys, z)
    contours = []

    for level in levels:
        for line in generator.lines(float(level)):
            if len(line) < 2:
                continue

            lon, lat = transformer.transform(line[:, 0], line[:, 1])
            points = [
                [_rounded(a), _rounded(b), _rounded(float(level), 6)]
                for a, b in zip(lon, lat)
            ]
            contours.append({"level": _rounded(float(level), 6), "points": points})

    grid_x, grid_y = np.meshgrid(xs, ys)
    lon_grid, lat_grid = transformer.transform(grid_x.ravel(), grid_y.ravel())

    return {
        "crs": f"EPSG:{body.epsg}",
        "interval": _rounded(step, 6),
        "levels": int(len(levels)),
        "grid": {
            "lon": _grid_list(np.asarray(lon_grid).reshape(z.shape)),
            "lat": _grid_list(np.asarray(lat_grid).reshape(z.shape)),
            "height": _grid_list(z),
        },
        "contours": contours,
    }