"""
Surface drainage routes. The DEM is sent from the browser, and the streams and catchment
are returned as row and column positions on the same grid.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from auth import get_current_user
from hydrology import run_surface_drainage

router = APIRouter(prefix="/hydrology", tags=["hydrology"])

MAX_NODES = 1_000_000


class DrainageIn(BaseModel):
    z: list[list[float | None]]
    cell_m: float = Field(gt=0, le=100, description="Measured grid spacing in metres")
    min_area_m2: float = Field(gt=0, description="Drainage area needed before a channel forms, in m²")
    outlet_row: int | None = None
    outlet_col: int | None = None


@router.post("/drainage")
def drainage(body: DrainageIn, user=Depends(get_current_user)):
    rows = len(body.z)
    cols = len(body.z[0]) if rows else 0

    if rows < 2 or cols < 2:
        raise HTTPException(status_code=400, detail="Generate a grid with at least 2 × 2 points first.")

    if any(len(row) != cols for row in body.z):
        raise HTTPException(status_code=400, detail="The grid rows have different lengths.")

    if rows * cols > MAX_NODES:
        raise HTTPException(
            status_code=400,
            detail=f"The grid has {rows * cols:,} points; the limit is {MAX_NODES:,}.",
        )

    if (body.outlet_row is None) != (body.outlet_col is None):
        raise HTTPException(status_code=400, detail="Give both the outlet row and column, or neither.")

    outlet = None
    if body.outlet_row is not None:
        if not (0 <= body.outlet_row < rows and 0 <= body.outlet_col < cols):
            raise HTTPException(status_code=400, detail="The outlet is outside the grid.")
        outlet = (body.outlet_row, body.outlet_col)

    try:
        return run_surface_drainage(body.z, body.cell_m, body.min_area_m2, outlet)

    except ImportError:
        raise HTTPException(
            status_code=501,
            detail="Surface drainage needs the whitebox package. Install it with: pip install whitebox",
        )

    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error))