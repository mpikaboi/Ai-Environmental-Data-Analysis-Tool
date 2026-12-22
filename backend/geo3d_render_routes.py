"""
Terrain image and turntable routes. Responses say which engine drew them and whether anything changed.
"""

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

from auth import get_current_user
from terrain_render import RenderSettings, TerrainError, render_terrain, render_turntable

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


class TurntableIn(RenderIn):
    resolution: Size = "1280x720"
    frames: int = Field(default=24, ge=4, le=36)
    duration_ms: int = Field(default=120, ge=40, le=1000)


def _settings(body: RenderIn) -> RenderSettings:
    return RenderSettings(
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


def _header_text(text: str) -> str:
    """Headers must be plain ASCII on one line."""
    return " ".join(text.encode("ascii", "replace").decode("ascii").split())[:500]


def _response(result, media_type: str, filename: str) -> Response:
    return Response(
        content=result.data,
        media_type=media_type,
        headers={
            "Content-Disposition": f'inline; filename="{filename}"',
            "X-Terrain-Engine": result.engine,
            "X-Terrain-Note": _header_text(result.note),
        },
    )


@router.post("/render")
def render_terrain_image(body: RenderIn, user=Depends(get_current_user)):
    try:
        result = render_terrain(body.xs, body.ys, body.z, _settings(body))
    except TerrainError as error:
        raise HTTPException(status_code=400, detail=str(error))
    except Exception as error:
        raise HTTPException(status_code=500, detail=f"The terrain image could not be rendered: {error}")

    return _response(result, "image/png", "terrain.png")


@router.post("/turntable")
def render_terrain_turntable(body: TurntableIn, user=Depends(get_current_user)):
    try:
        result = render_turntable(
            body.xs,
            body.ys,
            body.z,
            _settings(body),
            frames=body.frames,
            duration_ms=body.duration_ms,
        )
    except TerrainError as error:
        raise HTTPException(status_code=400, detail=str(error))
    except Exception as error:
        raise HTTPException(status_code=500, detail=f"The turntable could not be rendered: {error}")

    return _response(result, "image/gif", "terrain_turntable.gif")