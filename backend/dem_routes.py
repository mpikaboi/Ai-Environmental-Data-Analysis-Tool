"""Copernicus GLO-30 grid route. The backend reads the DEM and returns the grid for the boundary."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from auth import get_current_user
import dem_engine

router = APIRouter(prefix="/dem", tags=["dem"])


class CopernicusGridIn(BaseModel):
    ring: list[list[float]] = Field(
        min_length=3,
        max_length=2000,
        description="Boundary corners as [longitude, latitude]",
    )
    spacing_m: float = Field(gt=0, le=100)


@router.post("/copernicus-grid")
def copernicus_grid(body: CopernicusGridIn, user=Depends(get_current_user)):
    for corner in body.ring:
        if len(corner) != 2:
            raise HTTPException(status_code=400, detail="Each corner must be [longitude, latitude].")
        lon, lat = corner
        if not (-180 <= lon <= 180 and -90 <= lat <= 90):
            raise HTTPException(status_code=400, detail="A corner is outside the valid longitude or latitude range.")

    try:
        return dem_engine.build_grid(body.ring, body.spacing_m)

    except ImportError as error:
        raise HTTPException(
            status_code=501,
            detail=f"Copernicus DEM needs rasterio and scikit-image. Import error: {error}",
        )

    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error))