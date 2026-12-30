"""Copernicus GLO-30 grid route and sea-level height conversion."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from auth import get_current_user
import dem_engine
import geoid

router = APIRouter(prefix="/dem", tags=["dem"])


class CopernicusGridIn(BaseModel):
    ring: list[list[float]] = Field(
        min_length=3,
        max_length=2000,
        description="Boundary corners as [longitude, latitude]",
    )
    spacing_m: float = Field(gt=0, le=100)


class SeaLevelIn(BaseModel):
    points: list[list[float]] = Field(
        min_length=1,
        max_length=5000,
        description="Each item is [longitude, latitude, ellipsoidal_height_m]",
    )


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


@router.post("/to-sea-level")
def to_sea_level(body: SeaLevelIn, user=Depends(get_current_user)):
    points = []
    for item in body.points:
        if len(item) != 3:
            raise HTTPException(status_code=400, detail="Each point must be [longitude, latitude, height].")
        lon, lat, height = item
        if not (-180 <= lon <= 180 and -90 <= lat <= 90):
            raise HTTPException(status_code=400, detail="A point is outside the valid longitude or latitude range.")
        points.append((lon, lat, height))

    try:
        heights = geoid.to_sea_level(points)
    except RuntimeError as error:
        raise HTTPException(status_code=503, detail=str(error))

    return {"heights": heights, "datum": "EGM96 sea level (metres)"}