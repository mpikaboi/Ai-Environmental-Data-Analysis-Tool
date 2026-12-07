"""Authenticated chart generation and Supabase asset storage for GeoAnalysis."""

from __future__ import annotations

import io
import re
import uuid

import pandas as pd
from typing import Any, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile

try:
    from .auth import get_current_user, verify_analysis_ownership
    from .supabase_client import get_supabase_admin
    from .visualization_engine import generate_visualizations
except ImportError:
    from auth import get_current_user, verify_analysis_ownership
    from supabase_client import get_supabase_admin
    from visualization_engine import generate_visualizations


router = APIRouter(tags=["Visualisations"])

MAX_FILE_BYTES = 20 * 1024 * 1024
MAX_SHEETS = 6


def _targets(filename: str, content: bytes, errors: list) -> list:
    """(sheet, label) pairs to chart. A CSV, JSON or single-sheet workbook is one (None, None)."""
    if not filename.lower().endswith((".xlsx", ".xls")):
        return [(None, None)]

    try:
        names = pd.ExcelFile(io.BytesIO(content)).sheet_names
    except Exception:
        return [(None, None)]  # the normal path reports the read error

    if len(names) <= 1:
        return [(None, None)]

    if len(names) > MAX_SHEETS:
        errors.append({
            "filename": filename,
            "error": f"Charts were made for the first {MAX_SHEETS} of {len(names)} sheets.",
        })

    return [(name, f"{filename} - {name}") for name in names[:MAX_SHEETS]]
ALLOWED_EXTENSIONS = {"csv", "xlsx", "xls", "json"}
STORAGE_BUCKET = "reports"


def _safe_filename(filename: str) -> str:
    """Return a safe filename for Storage paths."""

    name = filename.rsplit(".", 1)[0] if "." in filename else filename
    return re.sub(r"[^a-zA-Z0-9_-]+", "_", name).strip("_") or "dataset"


def _upload_chart(
    png_bytes: bytes,
    user_id: str,
    analysis_id: str,
    chart_title: str,
    chart_type: str,
    dataset_name: str,
    chart_index: int,
) -> dict[str, Any]:
    """Upload one PNG and create its generated_assets metadata record."""

    supabase = get_supabase_admin()

    asset_id = str(uuid.uuid4())

    safe_dataset = _safe_filename(dataset_name)
    safe_title = _safe_filename(chart_title)

    storage_path = (
        f"users/{user_id}/analyses/{analysis_id}/charts/"
        f"{asset_id}_{safe_dataset}_{safe_title}.png"
    )

    try:
        # Upload the chart image to the private Storage bucket.
        supabase.storage.from_(STORAGE_BUCKET).upload(
            path=storage_path,
            file=png_bytes,
            file_options={
                "content-type": "image/png",
                "upsert": "false",
            },
        )

        # Store the chart's metadata in PostgreSQL.
        asset_record = {
            "id": asset_id,
            "user_id": user_id,
            "analysis_id": analysis_id,
            "asset_type": "chart",
            "title": chart_title,
            "storage_bucket": STORAGE_BUCKET,
            "storage_path": storage_path,
            "mime_type": "image/png",
            "metadata": {
                "chart_type": chart_type,
                "dataset": dataset_name,
                "chart_index": chart_index,
                "format": "png",
            },
        }

        response = (
            supabase.table("generated_assets")
            .insert(asset_record)
            .execute()
        )

        if not response.data:
            raise RuntimeError("Asset metadata was not returned by Supabase.")

        return response.data[0]

    except Exception as exc:
        # Avoid leaving an untracked file if the database insert fails.
        try:
            supabase.storage.from_(STORAGE_BUCKET).remove([storage_path])
        except Exception:
            pass

        raise RuntimeError(
            f"Could not save chart '{chart_title}' to Supabase."
        ) from exc


@router.post("/visualize")
async def visualize_files(
    analysis_id: Optional[str] = Form(default=None),
    files: list[UploadFile] = File(...),
    user=Depends(get_current_user),
):
    """Generate charts, store PNG assets and return frontend-compatible data."""

    if not files:
        raise HTTPException(
            status_code=400,
            detail="Attach at least one dataset.",
        )

    try:
        # Charts are saved to Supabase only when a saved analysis is given
        # (AI Geologist). The Analytics page sends none and just gets charts.
        analysis_id = (analysis_id or "").strip() or None
        save_charts = analysis_id is not None

        if save_charts:
            # Confirm the authenticated user owns the requested analysis.
            verify_analysis_ownership(
                analysis_id=analysis_id,
                user_id=str(user.id),
            )

    except HTTPException:
        raise

    except Exception:
        raise HTTPException(
            status_code=500,
            detail="Could not verify analysis ownership.",
        )

    results = []
    errors = []
    saved_assets = []

    for uploaded in files:

        filename = uploaded.filename or "dataset"

        extension = (
            filename.rsplit(".", 1)[-1].lower()
            if "." in filename
            else ""
        )

        if extension not in ALLOWED_EXTENSIONS:
            errors.append({
                "filename": filename,
                "error": "Use CSV, XLSX, XLS or JSON for automatic charting.",
            })
            continue

        content = await uploaded.read()

        if len(content) > MAX_FILE_BYTES:
            errors.append({
                "filename": filename,
                "error": "File exceeds the 20 MB visualisation limit.",
            })
            continue

        if not content:
            errors.append({
                "filename": filename,
                "error": "File is empty.",
            })
            continue

        # A workbook with several sheets gets charts for each sheet (up to MAX_SHEETS).
        for sheet, label in _targets(filename, content, errors):
            try:
                # Generate Base64 images and original PNG bytes.
                dataset_result = generate_visualizations(
                    filename,
                    content,
                    include_png_bytes=True,
                    sheet=sheet,
                    label=label,
                )

                charts_for_response = []

                for index, chart in enumerate(dataset_result["charts"]):

                    png_bytes = chart.pop("png_bytes", None)

                    if save_charts:
                        if not png_bytes:
                            raise RuntimeError(
                                f"PNG output missing for chart '{chart['title']}'."
                            )

                        asset = _upload_chart(
                            png_bytes=png_bytes,
                            user_id=str(user.id),
                            analysis_id=analysis_id,
                            chart_title=chart["title"],
                            chart_type=chart["type"],
                            dataset_name=dataset_result["dataset"],
                            chart_index=index,
                        )

                        # Return metadata and Base64 to the frontend.
                        # Never return raw binary PNG bytes.
                        chart["asset_id"] = asset["id"]
                        chart["storage_bucket"] = STORAGE_BUCKET
                        chart["storage_path"] = asset["storage_path"]

                        saved_assets.append({
                            "id": asset["id"],
                            "title": chart["title"],
                            "type": chart["type"],
                            "storage_path": asset["storage_path"],
                        })
                    else:
                        # Not saved: the chart image is returned inline only.
                        chart["asset_id"] = None
                        chart["storage_bucket"] = None
                        chart["storage_path"] = None

                    charts_for_response.append(chart)

                dataset_result["charts"] = charts_for_response
                results.append(dataset_result)

            except Exception as exc:
                errors.append({
                    "filename": label or filename,
                    "error": str(exc),
                })

    if not results:
        detail = "; ".join(
            f"{item['filename']}: {item['error']}"
            for item in errors
        )

        raise HTTPException(
            status_code=422,
            detail=detail or "No charts could be generated.",
        )

    return {
        "success": True,
        "analysis_id": analysis_id,
        "saved": save_charts,
        "datasets": results,
        "errors": errors,
        "chart_count": sum(
            len(item["charts"])
            for item in results
        ),
        "saved_assets": saved_assets,
    }