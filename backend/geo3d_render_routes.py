"""
Terrain still-image route. The response is a PNG, and its headers say which engine
drew it and whether anything was changed.
"""

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

from auth import get_current_user
from terrain_render import RenderSettings, TerrainError, render_terrain

router = APIRouter(prefix="/geo3d", tags=["geo3d"])

Size = Literal["1280x720", "1920x1080", "3840x2160"]
Engine = Literal["auto", "matplotlib", "pyvista"]


class RenderIn(BaseModel):
    xs: list[float] = Field(min_length=3)
    ys: list[float] = Field(min_length=3)
    z: list[list[float | None]]
    nodes: int = Field(default=300, ge=100, le=400)
    exaggeration: float = Field(default=2.0, ge=0.5, le=5.0)
    azimuth: float = Field(default=315.0, ge=0, le=360)
    light_elevation: float = Field(default=40.0, ge=10, le=80)
    colormap: str = "gist_earth"
    resolution: Size = "1920x1080"
    engine: Engine = "auto"
    camera_azimuth: float = Field(default=0.0, ge=0, le=360)
    camera_elevation: float = Field(default=35.0, ge=5, le=85)
    zoom: float = Field(default=1.0, ge=0.5, le=3.0)
    anti_alias: bool = True


def _header_text(text: str) -> str:
    """Headers must be plain ASCII on one line."""
    return " ".join(text.encode("ascii", "replace").decode("ascii").split())[:500]


@router.post("/render")
def render_terrain_image(body: RenderIn, user=Depends(get_current_user)):
    settings = RenderSettings(
        nodes=body.nodes,
        exaggeration=body.exaggeration,
        azimuth=body.azimuth,
        light_elevation=body.light_elevation,
        colormap=body.colormap,
        resolution=body.resolution,
        engine=body.engine,
        camera_azimuth=body.camera_azimuth,
        camera_elevation=body.camera_elevation,
        zoom=body.zoom,
        anti_alias=body.anti_alias,
    )

    try:
        result = render_terrain(body.xs, body.ys, body.z, settings)
    except TerrainError as error:
        raise HTTPException(status_code=400, detail=str(error))
    except Exception as error:
        raise HTTPException(status_code=500, detail=f"The terrain image could not be rendered: {error}")

    return Response(
        content=result.data,
        media_type="image/png",
        headers={
            "Content-Disposition": 'inline; filename="terrain.png"',
            "X-Terrain-Engine": result.engine,
            "X-Terrain-Note": _header_text(result.note),
        },
    )