"""Endpoints for the Data Explorer: sheets, profile, paginated rows and CSV export.

Every route checks that the file belongs to the signed-in user. Rows come straight from the
stored file, calculated by Python, never from an AI summary.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response

try:
    from .auth import get_current_user
    from .supabase_client import get_supabase_admin
    from . import data_engine
    from .section_routes import BUCKET, _owned_file
except ImportError:
    from auth import get_current_user
    from supabase_client import get_supabase_admin
    import data_engine
    from section_routes import BUCKET, _owned_file

router = APIRouter(prefix="/data", tags=["Data engine"])


def _tables(file_id: str, user_id: str) -> tuple:
    """The file's sheets as DataFrames, plus the file row."""
    file = _owned_file(file_id, user_id)

    if not data_engine.is_table(file["name"]):
        raise HTTPException(status_code=422, detail="The Data Explorer is for CSV and Excel files.")

    def load() -> bytes:
        try:
            return get_supabase_admin().storage.from_(BUCKET).download(file["storage_path"])
        except Exception:
            raise HTTPException(status_code=502, detail="Could not read the file from storage.")

    try:
        return data_engine.cached_tables((file_id, file["storage_path"]), load, file["name"]), file
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(status_code=422, detail=f"This file could not be read ({type(error).__name__}: {error}).")


def _sheet(tables: dict, sheet: str):
    if not sheet:
        return next(iter(tables.values())), next(iter(tables))

    if sheet not in tables:
        raise HTTPException(status_code=404, detail="Sheet not found.")

    return tables[sheet], sheet


@router.get("/sheets/{file_id}")
def sheets(file_id: str, user=Depends(get_current_user)):
    tables, file = _tables(file_id, user.id)

    return {
        "file_id": file_id,
        "name": file["name"],
        "sheets": [{"name": name, "rows": int(len(frame)), "columns": int(len(frame.columns))} for name, frame in tables.items()],
    }


@router.get("/profile/{file_id}")
def profile(file_id: str, user=Depends(get_current_user)):
    tables, file = _tables(file_id, user.id)
    return {"name": file["name"], **data_engine.profile(tables)}


@router.get("/table/{file_id}")
def table(
    file_id: str,
    sheet: str = "",
    page: int = 1,
    page_size: int = 50,
    q: str = "",
    sort: str = "",
    desc: bool = False,
    user=Depends(get_current_user),
):
    tables, _ = _tables(file_id, user.id)
    frame, name = _sheet(tables, sheet)
    return {"sheet": name, **data_engine.page_table(frame, page, page_size, q, sort, desc)}


@router.get("/export/{file_id}")
def export(file_id: str, sheet: str = "", q: str = "", sort: str = "", desc: bool = False, user=Depends(get_current_user)):
    tables, file = _tables(file_id, user.id)
    frame, name = _sheet(tables, sheet)

    return Response(
        content=data_engine.export_csv(frame, q, sort, desc),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{name}.csv"'},
    )
