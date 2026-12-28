"""Topographic map route. The elevation grid is sent from the browser; hillshade and contours come back."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from auth import get_current_user
import terrain_dem

router = APIRouter(prefix="/terrain", tags=["terrain"])


class TopographicIn(BaseModel):
    z: list[list[float | None]]
    cell_m: float = Field(gt=0, le=100, description="Measured grid spacing in metres")


@router.post("/topographic")
def topographic(body: TopographicIn, user=Depends(get_current_user)):
    rows = len(body.z)
    cols = len(body.z[0]) if rows else 0

    if rows < 3 or cols < 3:
        raise HTTPException(status_code=400, detail="Generate a grid with at least 3 × 3 points first.")

    if any(len(row) != cols for row in body.z):
        raise HTTPException(status_code=400, detail="The grid rows have different lengths.")

    try:
        return terrain_dem.render(body.z, body.cell_m)
    except ImportError as error:
        raise HTTPException(
            status_code=501,
            detail=f"Topographic maps need scikit-image. Import error: {error}",
        )
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error))