"""
Routes that turn saved grids and points into 3D models.

  POST /geo3d/mesh            grid -> OBJ file (download)
  POST /geo3d/points-to-grid  points -> grid, using the same gridding as the Analytics studio
"""

import json
import re
from typing import Literal

import numpy as np
import pandas as pd
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

from auth import get_current_user
from chart_builder3d import interpolate_grid
from model_export import ModelError, grid_to_obj

router = APIRouter(prefix="/geo3d", tags=["geo3d"])

MAX_POINTS = 20000


class MeshIn(BaseModel):
    xs: list[float] = Field(min_length=2)
    ys: list[float] = Field(min_length=2)
    z: list[list[float | None]]
    title: str = Field(default="terrain", min_length=1, max_length=120)
    exaggeration: float = Field(default=1.0, ge=0.5, le=5.0)


class PointIn(BaseModel):
    x: float
    y: float
    z: float


class PointsGridIn(BaseModel):
    points: list[PointIn] = Field(min_length=3, max_length=MAX_POINTS)
    gridding: Literal["kriging", "idw", "linear"] = "kriging"
    grid_nodes: int = Field(default=120, ge=10, le=400)


def _safe_name(title: str) -> str:
    return re.sub(r"[^A-Za-z0-9_-]+", "_", title).strip("_") or "terrain"


@router.post("/mesh")
def export_mesh(body: MeshIn, user=Depends(get_current_user)):
    try:
        data = grid_to_obj(body.xs, body.ys, body.z, body.title, body.exaggeration)
    except ModelError as error:
        raise HTTPException(status_code=400, detail=str(error))

    return Response(
        content=data,
        media_type="model/obj",
        headers={"Content-Disposition": f'attachment; filename="{_safe_name(body.title)}.obj"'},
    )


@router.post("/points-to-grid")
def points_to_grid(body: PointsGridIn, user=Depends(get_current_user)):
    frame = pd.DataFrame([point.model_dump() for point in body.points])

    try:
        xs, ys, surface, checks = interpolate_grid(
            frame,
            {
                "gridding": body.gridding,
                "grid_nodes": body.grid_nodes,
                "blank_outside": True,
            },
        )
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error))

    return {
        "xs": [float(value) for value in xs],
        "ys": [float(value) for value in ys],
        "z": [[float(value) if np.isfinite(value) else None for value in row] for row in surface],
        "checks": json.loads(json.dumps(checks, default=float)),
    }