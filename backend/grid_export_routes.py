"""Standard exports of a generated grid: CSV with UTM coordinates, GeoJSON for QGIS, KML for Google Earth, GeoTIFF for QGIS and GDAL."""
from __future__ import annotations

import csv
import io
import json
import re
from typing import Literal
from xml.sax.saxutils import escape

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field
from pyproj import Transformer

from auth import get_current_user
import dem_raster
import geoid

router = APIRouter(prefix="/export", tags=["export"])

UTM_EPSG = 32735          # WGS 84 / UTM zone 35S: Kitwe and most of Zambia
MAX_POINTS = 1_000_000
MAX_KML_POINTS = 50_000   # KML placemarks are heavy; larger grids export CSV and GeoJSON only
DATUM_NOTE = (
    "Elevations are heights above mean sea level (EGM96 geoid). "
    "Coordinates: longitude and latitude in WGS 84; easting and northing in UTM zone 35S (EPSG:32735)."
)


class GridPointIn(BaseModel):
    row: int
    col: int
    lon: float = Field(ge=-180, le=180)
    lat: float = Field(ge=-90, le=90)
    elevation: float


class GridExportIn(BaseModel):
    spacing_m: float = Field(gt=0, le=100)
    name: str = Field(default="dem", max_length=80)
    # "msl": elevations are already above sea level (the grid's default now).
    # "ellipsoidal": raw WGS 84 heights, converted here.
    height_datum: Literal["msl", "ellipsoidal"] = "msl"
    points: list[GridPointIn] = Field(min_length=1, max_length=MAX_POINTS)


def _sea_level_heights(body: GridExportIn) -> list[float]:
    if body.height_datum == "msl":
        return [p.elevation for p in body.points]
    try:
        return geoid.to_sea_level([(p.lon, p.lat, p.elevation) for p in body.points])
    except RuntimeError as error:
        raise HTTPException(status_code=503, detail=str(error))


def _rows(body: GridExportIn) -> list[dict]:
    lons = [p.lon for p in body.points]
    lats = [p.lat for p in body.points]
    msl = _sea_level_heights(body)

    to_utm = Transformer.from_crs("EPSG:4326", f"EPSG:{UTM_EPSG}", always_xy=True)
    eastings, northings = to_utm.transform(lons, lats)

    return [
        {
            "point_id": i + 1,
            "row": p.row,
            "col": p.col,
            "lon_wgs84": round(p.lon, 7),
            "lat_wgs84": round(p.lat, 7),
            "easting_utm35s_m": round(float(eastings[i]), 2),
            "northing_utm35s_m": round(float(northings[i]), 2),
            "elevation_msl_m": round(float(msl[i]), 2),
            "spacing_m": body.spacing_m,
        }
        for i, p in enumerate(body.points)
    ]


def _csv(rows: list[dict]) -> str:
    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, fieldnames=list(rows[0].keys()))
    writer.writeheader()
    writer.writerows(rows)
    return buffer.getvalue()


def _geojson(rows: list[dict]) -> str:
    features = [
        {
            "type": "Feature",
            "geometry": {
                "type": "Point",
                "coordinates": [r["lon_wgs84"], r["lat_wgs84"], r["elevation_msl_m"]],
            },
            "properties": {k: v for k, v in r.items() if k not in ("lon_wgs84", "lat_wgs84")},
        }
        for r in rows
    ]
    return json.dumps({
        "type": "FeatureCollection",
        "name": "dem_points",
        "description": DATUM_NOTE,
        "features": features,
    })


def _kml(rows: list[dict], name: str) -> str:
    placemarks = "".join(
        "<Placemark>"
        f"<name>{r['point_id']}</name>"
        "<Point><altitudeMode>absolute</altitudeMode>"
        f"<coordinates>{r['lon_wgs84']},{r['lat_wgs84']},{r['elevation_msl_m']}</coordinates>"
        "</Point></Placemark>"
        for r in rows
    )
    return (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<kml xmlns="http://www.opengis.net/kml/2.2"><Document>'
        f"<name>{escape(name)}</name><description>{escape(DATUM_NOTE)}</description>"
        + placemarks
        + "</Document></kml>"
    )


def _safe_name(name: str) -> str:
    return re.sub(r"[^A-Za-z0-9_-]+", "_", name).strip("_") or "dem"


@router.post("/grid")
def export_grid(body: GridExportIn, user=Depends(get_current_user)):
    rows = _rows(body)
    note = DATUM_NOTE
    if len(rows) > MAX_KML_POINTS:
        note += f" KML not written: over {MAX_KML_POINTS:,} points."

    return {
        "points": len(rows),
        "csv": _csv(rows),
        "geojson": _geojson(rows),
        "kml": _kml(rows, body.name) if len(rows) <= MAX_KML_POINTS else None,
        "note": note,
    }


@router.post("/geotiff")
def export_geotiff(body: GridExportIn, user=Depends(get_current_user)):
    lons = [p.lon for p in body.points]
    lats = [p.lat for p in body.points]
    msl = _sea_level_heights(body)

    try:
        result = dem_raster.build_raster(lons, lats, msl, body.spacing_m)
        data = dem_raster.to_geotiff_bytes(result)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error))

    return Response(
        content=data,
        media_type="image/tiff",
        headers={"Content-Disposition": f'attachment; filename="{_safe_name(body.name)}.tif"'},
    )