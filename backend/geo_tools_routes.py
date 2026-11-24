"""Authenticated routes for the formula calculator and KML analysis.

Add to main.py exactly like visualization_routes:
    from geo_tools_routes import router as geo_tools_router
    app.include_router(geo_tools_router)
"""
from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from pydantic import BaseModel, Field

import calculator
import geo_coords
import kml_engine
from auth import get_current_user

router = APIRouter(tags=["Geo tools"])


class EvaluateRequest(BaseModel):
    formula_id: str | None = None
    expression: str | None = Field(default=None, max_length=calculator.MAX_EXPRESSION_LENGTH)
    values: dict[str, Any] = Field(default_factory=dict)


@router.get("/calc/formulas")
def get_formulas(user=Depends(get_current_user)):
    return {"formulas": calculator.list_formulas()}


@router.post("/calc/evaluate")
def evaluate(body: EvaluateRequest, user=Depends(get_current_user)):
    try:
        if body.formula_id:
            return calculator.evaluate_formula(body.formula_id, body.values)
        if body.expression:
            return calculator.evaluate_custom(body.expression, body.values)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="Unknown formula.") from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    raise HTTPException(status_code=400, detail="Send a formula_id or an expression.")


@router.post("/kml/analyze")
async def analyze_kml_upload(file: UploadFile = File(...), user=Depends(get_current_user)):
    name = file.filename or "upload.kml"
    if not name.lower().endswith((".kml", ".kmz")):
        raise HTTPException(status_code=400, detail="Upload a .kml or .kmz file.")
    content = await file.read()
    try:
        return kml_engine.analyze_kml(content, name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


# ---------------------------------------------------------
# Location: place search and datum conversion
# ---------------------------------------------------------

class ConvertRequest(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    datum: Literal["wgs84", "arc1950"] = "wgs84"


@router.post("/geo/convert")
def convert_location(body: ConvertRequest, user=Depends(get_current_user)):
    """Return the same location in WGS 84 and Arc 1950, with UTM for both."""
    try:
        return geo_coords.convert_location(body.lat, body.lon, body.datum)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/geo/geocode")
async def geocode_place(
    q: str = Query(min_length=2, max_length=200),
    user=Depends(get_current_user),
):
    """Find places by name. Coordinates are WGS 84."""
    try:
        results = await geo_coords.search_places(q.strip())
    except ValueError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return {"query": q, "results": results}
