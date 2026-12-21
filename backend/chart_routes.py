"""
Saved chart layers. Each layer is a raw file (.grd, .asc, .dat, .csv or .json) stored in the
private reports bucket under the owner's folder, and recorded in chart_layers.

Access rules:
  - Every route only sees layers owned by the signed-in user.
  - A layer that belongs to someone else returns "not found", so its existence is not revealed.
  - Files are stored at <user_id>/charts/<layer_id>.<ext>, which matches the storage policies.
"""

from __future__ import annotations

import re
import uuid
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

from auth import get_current_user
from chart_formats import (
    FIGURE_FORMATS,
    GRID_FORMATS,
    POINT_FORMATS,
    grid_json,
    read_asc,
    read_figure,
    read_grd,
    read_points,
    write_asc,
    write_figure,
    write_grd,
    write_points,
)
from supabase_client import get_supabase_admin

router = APIRouter(prefix="/charts", tags=["charts"])

BUCKET = "reports"


class GridIn(BaseModel):
    xs: list[float]
    ys: list[float]
    z: list[list[float | None]]


class PointIn(BaseModel):
    x: float
    y: float
    z: float | None = None
    label: str = ""


class SaveIn(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    format: Literal["grd", "asc", "dat", "csv", "json"]
    grid: GridIn | None = None
    points: list[PointIn] | None = None
    figure: dict[str, Any] | None = None


def _owned(layer_id: str, user_id: str) -> dict:
    """The layer, but only if the signed-in user owns it. Otherwise 404, which reveals nothing."""
    res = (
        get_supabase_admin()
        .table("chart_layers")
        .select("*")
        .eq("id", layer_id)
        .eq("user_id", user_id)
        .maybe_single()
        .execute()
    )

    if res is None or not res.data:
        raise HTTPException(status_code=404, detail="Saved layer not found.")

    return res.data


def _read_raw(row: dict) -> bytes:
    return get_supabase_admin().storage.from_(row["storage_bucket"]).download(row["storage_path"])


def _as_metadata(row: dict) -> dict:
    return {"kind": row["kind"], "format": row["format"], "count": row["count"]}


@router.post("/save")
def save_layer(body: SaveIn, user=Depends(get_current_user)):
    supabase = get_supabase_admin()
    fmt = body.format

    try:
        if fmt in GRID_FORMATS:
            if body.grid is None:
                raise HTTPException(status_code=400, detail="Grid formats need a contour or surface chart.")

            grid = body.grid
            raw = write_grd(grid.xs, grid.ys, grid.z) if fmt == "grd" else write_asc(grid.xs, grid.ys, grid.z)
            kind, count = "grid", len(grid.xs) * len(grid.ys)

        elif fmt in POINT_FORMATS:
            if not body.points:
                raise HTTPException(status_code=400, detail="Point formats need points from the chart.")

            raw = write_points([point.model_dump() for point in body.points], fmt)
            kind, count = "points", len(body.points)

        else:
            if body.figure is None:
                raise HTTPException(status_code=400, detail="The JSON format needs a chart to save.")

            raw = write_figure(body.figure)
            kind, count = "figure", len(body.figure.get("data", []))
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error

    layer_id = str(uuid.uuid4())
    path = f"{user.id}/charts/{layer_id}.{fmt}"
    mime = {**GRID_FORMATS, **POINT_FORMATS, **FIGURE_FORMATS}[fmt]

    try:
        supabase.storage.from_(BUCKET).upload(path, raw, {"content-type": mime, "upsert": "false"})
    except Exception as error:
        raise HTTPException(status_code=500, detail=f"The file could not be stored: {error}") from error

    row = {
        "id": layer_id,
        "user_id": user.id,
        "kind": kind,
        "format": fmt,
        "title": body.title.strip(),
        "storage_bucket": BUCKET,
        "storage_path": path,
        "mime_type": mime,
        "count": count,
    }

    try:
        result = supabase.table("chart_layers").insert(row).execute()
    except Exception as error:
        supabase.storage.from_(BUCKET).remove([path])
        raise HTTPException(status_code=500, detail=f"The layer could not be recorded: {error}") from error

    saved = result.data[0] if result.data else row
    return {"id": saved["id"], "title": saved["title"], "metadata": _as_metadata(saved)}


@router.get("/assets")
def list_layers(user=Depends(get_current_user)):
    res = (
        get_supabase_admin()
        .table("chart_layers")
        .select("id, title, kind, format, count, created_at")
        .eq("user_id", user.id)
        .order("created_at", desc=True)
        .execute()
    )

    return [
        {
            "id": row["id"],
            "title": row["title"],
            "created_at": row["created_at"],
            "metadata": _as_metadata(row),
        }
        for row in (res.data or [])
    ]


@router.get("/assets/{layer_id}")
def load_layer(layer_id: str, user=Depends(get_current_user)):
    row = _owned(layer_id, user.id)

    try:
        raw = _read_raw(row)

        if row["kind"] == "figure":
            return {"id": row["id"], "title": row["title"], "kind": "figure", "figure": read_figure(raw)}

        if row["kind"] == "grid":
            xs, ys, z = read_grd(raw) if row["format"] == "grd" else read_asc(raw)
            return {"id": row["id"], "title": row["title"], "kind": "grid", **grid_json(xs, ys, z)}

        return {"id": row["id"], "title": row["title"], "kind": "points", "points": read_points(raw, row["format"])}
    except ValueError as error:
        raise HTTPException(status_code=422, detail=f"The saved file could not be read: {error}") from error


@router.get("/assets/{layer_id}/raw")
def download_layer(layer_id: str, user=Depends(get_current_user)):
    row = _owned(layer_id, user.id)
    safe = re.sub(r"[^A-Za-z0-9_-]+", "_", row["title"]).strip("_") or "layer"

    return Response(
        content=_read_raw(row),
        media_type=row["mime_type"],
        headers={"Content-Disposition": f'attachment; filename="{safe}.{row["format"]}"'},
    )


@router.delete("/assets/{layer_id}")
def delete_layer(layer_id: str, user=Depends(get_current_user)):
    row = _owned(layer_id, user.id)
    supabase = get_supabase_admin()
    supabase.storage.from_(row["storage_bucket"]).remove([row["storage_path"]])
    supabase.table("chart_layers").delete().eq("id", layer_id).eq("user_id", user.id).execute()
    return {"deleted": True}