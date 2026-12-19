"""Endpoints for the Data Explorer: sheets, profile, paginated rows and export.

Every route checks that the file belongs to the signed-in user. Rows come straight from the
stored file, calculated by Python, never from an AI summary.
"""

from __future__ import annotations

import json
import os

import pandas as pd

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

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


def _state_row(file_id: str, sheet: str) -> dict:
    row = (
        get_supabase_admin()
        .table("file_sheet_state")
        .select("transforms,view")
        .eq("file_id", file_id)
        .eq("sheet", sheet)
        .limit(1)
        .execute()
        .data
    )
    return row[0] if row else {"transforms": [], "view": {}}


def _save_state(file_id: str, user_id: str, sheet: str, **fields) -> None:
    row = {"file_id": file_id, "user_id": user_id, "sheet": sheet, **fields}

    try:
        get_supabase_admin().table("file_sheet_state").upsert(row, on_conflict="file_id,sheet").execute()
    except Exception:
        pass  # saving the state is a convenience; the response the user sees is unaffected


def _cleaned_table(tables: dict, sheet_name: str, file_id: str):
    """The sheet with its saved cleaning/shaping steps applied. Returns (frame, sheet name, skipped steps)."""
    frame, name = _sheet(tables, sheet_name)
    state = _state_row(file_id, name)
    cleaned, skipped = data_engine.apply_transforms(frame, state["transforms"])
    return cleaned, name, skipped


def _filters(raw: str) -> list:
    """Filters arrive as a JSON list in the query string."""
    if not raw:
        return []

    try:
        value = json.loads(raw)
    except ValueError:
        raise HTTPException(status_code=400, detail="The filters are not valid.")

    if not isinstance(value, list):
        raise HTTPException(status_code=400, detail="The filters are not valid.")

    return value


@router.get("/sheets/{file_id}")
def sheets(file_id: str, user=Depends(get_current_user)):
    tables, file = _tables(file_id, user.id)
    states = (
        get_supabase_admin().table("file_sheet_state").select("sheet,transforms,view").eq("file_id", file_id).execute().data
    )
    by_sheet = {row["sheet"]: row for row in states}

    return {
        "file_id": file_id,
        "name": file["name"],
        "sheets": [
            {
                "name": name,
                "rows": int(len(frame)),
                "columns": int(len(frame.columns)),
                "cleaned": bool(by_sheet.get(name, {}).get("transforms")),
                "view": by_sheet.get(name, {}).get("view") or {},
            }
            for name, frame in tables.items()
        ],
    }


@router.get("/profile/{file_id}")
def profile(file_id: str, refresh: bool = False, user=Depends(get_current_user)):
    """The statistics of every sheet. Saved after the first calculation; refresh=true recalculates."""
    file = _owned_file(file_id, user.id)
    supabase = get_supabase_admin()

    if not refresh:
        saved = supabase.table("file_profiles").select("profile").eq("file_id", file_id).limit(1).execute().data

        if saved:
            return {"name": file["name"], "saved": True, **saved[0]["profile"]}

    tables, file = _tables(file_id, user.id)
    result = data_engine.profile(tables)

    try:
        supabase.table("file_profiles").upsert({"file_id": file_id, "user_id": user.id, "profile": result}).execute()
    except Exception:
        pass  # saving is a convenience: the statistics are still returned

    return {"name": file["name"], "saved": False, **result}


@router.get("/table/{file_id}")
def table(
    file_id: str,
    sheet: str = "",
    page: int = 1,
    page_size: int = 50,
    q: str = "",
    sort: str = "",
    desc: bool = False,
    filters: str = "",
    remember: bool = True,
    user=Depends(get_current_user),
):
    tables, _ = _tables(file_id, user.id)
    frame, name, skipped = _cleaned_table(tables, sheet, file_id)
    parsed_filters = _filters(filters)

    if remember:
        _save_state(
            file_id, user.id, name,
            view={"search": q, "sort": sort, "desc": desc, "filters": parsed_filters, "page": page, "page_size": page_size},
        )

    try:
        result = data_engine.page_table(frame, page, page_size, q, sort, desc, parsed_filters)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error))

    return {"sheet": name, "skipped_steps": skipped, **result}


@router.get("/state/{file_id}")
def state(file_id: str, sheet: str = "", user=Depends(get_current_user)):
    """The saved cleaning steps and view for a sheet, so the Explorer can restore exactly where the user left off."""
    tables, _ = _tables(file_id, user.id)
    _, name = _sheet(tables, sheet)
    return {"sheet": name, **_state_row(file_id, name)}


EXPORT_FORMATS = {
    "csv": ("text/csv", "csv", data_engine.export_csv),
    "xlsx": ("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx", data_engine.export_excel),
    "json": ("application/json", "json", data_engine.export_json),
}


@router.get("/export/{file_id}")
def export(
    file_id: str,
    sheet: str = "",
    q: str = "",
    sort: str = "",
    desc: bool = False,
    filters: str = "",
    format: str = "csv",
    user=Depends(get_current_user),
):
    if format not in EXPORT_FORMATS:
        raise HTTPException(status_code=400, detail=f"Unknown export format: {format}. Use csv, xlsx or json.")

    tables, file = _tables(file_id, user.id)
    frame, name, _ = _cleaned_table(tables, sheet, file_id)
    media_type, extension, writer = EXPORT_FORMATS[format]

    try:
        content = writer(frame, q, sort, desc, _filters(filters))
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error))

    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{name}.{extension}"'},
    )


class QueryRequest(BaseModel):
    file_id: str
    sheet: str = ""
    query: dict = Field(default_factory=dict)


@router.post("/query")
def query(body: QueryRequest, user=Depends(get_current_user)):
    """Filter, rank, group and aggregate a sheet. Python runs it over every row, after any
    cleaning/shaping steps saved for that sheet."""
    tables, _ = _tables(body.file_id, user.id)
    frame, name, _ = _cleaned_table(tables, body.sheet, body.file_id)

    try:
        return {"sheet": name, **data_engine.run_query(frame, body.query)}
    except (ValueError, KeyError, TypeError) as error:
        raise HTTPException(status_code=422, detail=f"The query could not run: {error}")


# ------------------------------------------------------------- clean & shape

class TransformRequest(BaseModel):
    file_id: str
    sheet: str = ""
    step: dict


class TransformsRequest(BaseModel):
    file_id: str
    sheet: str = ""
    transforms: list = Field(default_factory=list)


def _preview_result(name: str, cleaned, skipped) -> dict:
    preview = data_engine.page_table(cleaned, 1, 20)
    return {"sheet": name, "skipped_steps": skipped, "preview": preview}


@router.get("/transforms/{file_id}")
def list_transforms(file_id: str, sheet: str = "", user=Depends(get_current_user)):
    tables, _ = _tables(file_id, user.id)
    _, name = _sheet(tables, sheet)
    return {"sheet": name, "transforms": _state_row(file_id, name)["transforms"]}


@router.post("/transforms/add")
def add_transform(body: TransformRequest, user=Depends(get_current_user)):
    """Adds one cleaning/shaping step (on top of whatever is already saved) and returns a preview."""
    tables, _ = _tables(body.file_id, user.id)
    frame, name = _sheet(tables, body.sheet)
    steps = _state_row(body.file_id, name)["transforms"] + [body.step]

    cleaned, skipped = data_engine.apply_transforms(frame, steps)
    own_error = next((item for item in skipped if item["step"] == body.step), None)

    if own_error:
        raise HTTPException(status_code=422, detail=own_error["reason"])

    _save_state(body.file_id, user.id, name, transforms=steps)
    return _preview_result(name, cleaned, skipped)


@router.post("/transforms/set")
def set_transforms(body: TransformsRequest, user=Depends(get_current_user)):
    """Replaces the whole list of steps (used to remove or reorder one)."""
    tables, _ = _tables(body.file_id, user.id)
    frame, name = _sheet(tables, body.sheet)
    cleaned, skipped = data_engine.apply_transforms(frame, body.transforms)
    _save_state(body.file_id, user.id, name, transforms=body.transforms)
    return _preview_result(name, cleaned, skipped)


@router.post("/transforms/clear")
def clear_transforms(body: TransformRequest, user=Depends(get_current_user)):
    tables, _ = _tables(body.file_id, user.id)
    frame, name = _sheet(tables, body.sheet)
    _save_state(body.file_id, user.id, name, transforms=[])
    return _preview_result(name, frame, [])


# --------------------------------------------------------------- elevation

@router.get("/elevation/{file_id}")
def elevation_columns(file_id: str, sheet: str = "", user=Depends(get_current_user)):
    """Columns that look like collar elevation and water level, to confirm or pick from."""
    tables, _ = _tables(file_id, user.id)
    frame, name, _ = _cleaned_table(tables, sheet, file_id)
    return {"sheet": name, **data_engine.detect_elevation_columns(frame)}


class ElevationRequest(BaseModel):
    file_id: str
    sheet: str = ""
    collar_column: str
    water_column: str
    new_column: str = "Elevation"


@router.post("/elevation")
def add_elevation(body: ElevationRequest, user=Depends(get_current_user)):
    """
    Adds a saved step: elevation = collar minus water, for every row, placed directly after
    the water column. Rows with a missing value are left blank.
    """
    tables, _ = _tables(body.file_id, user.id)
    frame, name = _sheet(tables, body.sheet)
    step = {
        "op": "calculate_elevation",
        "collar_column": body.collar_column,
        "water_column": body.water_column,
        "new_column": body.new_column,
    }
    steps = _state_row(body.file_id, name)["transforms"] + [step]

    try:
        cleaned, skipped = data_engine.apply_transforms(frame, steps)
    except Exception as error:
        raise HTTPException(status_code=422, detail=str(error))

    own_error = next((item for item in skipped if item["step"] == step), None)

    if own_error:
        raise HTTPException(status_code=422, detail=own_error["reason"])

    _save_state(body.file_id, user.id, name, transforms=steps)
    return _preview_result(name, cleaned, skipped)


# -------------------------------------------------------------- coordinates

@router.get("/coordinates/{file_id}")
def coordinate_columns(file_id: str, sheet: str = "", user=Depends(get_current_user)):
    """Columns that look like a borehole id and coordinates, to confirm or pick from."""
    tables, _ = _tables(file_id, user.id)
    frame, name, _ = _cleaned_table(tables, sheet, file_id)
    return {"sheet": name, **data_engine.detect_coordinate_columns(frame)}


class DistanceRequest(BaseModel):
    file_id: str
    sheet: str = ""
    id_column: str
    x_column: str
    y_column: str
    kind: str = "latlon"


@router.post("/distances")
def distances(body: DistanceRequest, user=Depends(get_current_user)):
    """One table per borehole: every other borehole with its distance in metres, nearest first."""
    tables, _ = _tables(body.file_id, user.id)
    frame, name, _ = _cleaned_table(tables, body.sheet, body.file_id)

    try:
        return {"sheet": name, **data_engine.borehole_distances(frame, body.id_column, body.x_column, body.y_column, body.kind)}
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error))


# ------------------------------------------------------------ chat attachments

ATTACHMENT_MAX_CHARS = int(os.getenv("ATTACHMENT_MAX_CHARS", "40000"))


def view_rows(frame: pd.DataFrame, search: str = "", sort: str = "", descending: bool = False, filters: list | None = None) -> pd.DataFrame:
    """The rows the Data Explorer is showing: after filters, search and sort (all rows, not one page)."""
    return data_engine.view_rows(frame, search, sort, descending, filters)


def _limited_csv(frame: pd.DataFrame, title: str, max_chars: int) -> dict:
    """
    A title, then as many whole CSV rows as fit in max_chars. The result says how many rows
    were included, so the AI never claims to have seen rows that were left out.
    """
    total = int(len(frame))
    columns = ", ".join(str(column) for column in frame.columns)
    header = f"{title}\nTotal rows: {total}. Columns: {columns}\n"
    budget = max(0, max_chars - len(header))
    csv_text = frame.to_csv(index=False).rstrip("\n")

    if len(csv_text) <= budget:
        included = total
        body = csv_text
    else:
        body = csv_text[:budget]
        body = body[: body.rfind("\n")] if "\n" in body else ""
        included = body.count("\n")

    return {
        "title": title,
        "rows_total": total,
        "rows_included": included,
        "truncated": included < total,
        "text": header + body + (
            f"\n[Showing {included} of {total} rows. The remaining rows were left out to fit the limit.]"
            if included < total else ""
        ),
    }


def table_attachment(frame: pd.DataFrame, title: str, max_chars: int = ATTACHMENT_MAX_CHARS) -> dict:
    """The viewed rows as CSV text for the chat."""
    return _limited_csv(frame, title, max_chars)


def distance_attachment(result: dict, title: str, max_chars: int = ATTACHMENT_MAX_CHARS) -> dict:
    """The borehole distance tables flattened to one row per pair, for the chat."""
    rows = [
        {
            "Borehole": table["hole"],
            "X": table["x"],
            "Y": table["y"],
            "Nearest borehole": neighbour["hole"],
            "Distance (m)": neighbour["distance_m"],
        }
        for table in result["tables"]
        for neighbour in table["neighbours"]
    ]
    frame = pd.DataFrame(rows, columns=["Borehole", "X", "Y", "Nearest borehole", "Distance (m)"])
    return _limited_csv(frame, title, max_chars)


class DistanceSettings(BaseModel):
    id_column: str
    x_column: str
    y_column: str
    kind: str = "latlon"


class AttachmentRequest(BaseModel):
    file_id: str
    sheet: str = ""
    q: str = ""
    sort: str = ""
    desc: bool = False
    filters: list = Field(default_factory=list)
    distances: DistanceSettings | None = None


@router.post("/attachment")
def chat_attachment(body: AttachmentRequest, user=Depends(get_current_user)):
    """
    What the Data Explorer is showing, ready to attach to the chat: the viewed rows (after
    filters, search and sort) and, if requested, the borehole distance tables. Each part is
    limited to fit the AI's context, and says how many rows it includes.
    """
    tables, _ = _tables(body.file_id, user.id)
    frame, name, _ = _cleaned_table(tables, body.sheet, body.file_id)

    planned = 1 + (1 if body.distances else 0)
    max_chars = data_engine.ATTACHMENT_MAX_CHARS // planned

    try:
        viewed = data_engine.view_rows(frame, body.q, body.sort, body.desc, body.filters)
        parts = [
            data_engine.table_attachment(
                viewed,
                f'Viewed table "{name}" (filters: {len(body.filters)}, search: "{body.q}" )',
                max_chars,
            )
        ]

        if body.distances:
            result = data_engine.borehole_distances(
                frame, body.distances.id_column, body.distances.x_column, body.distances.y_column, body.distances.kind
            )
            parts.append(
                data_engine.distance_attachment(
                    result,
                    f'Borehole distances in metres, from "{name}" (nearest first)',
                    max_chars,
                )
            )
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error))

    return {"sheet": name, "parts": parts}


# ------------------------------------------------------ selection statistics

class SelectionRequest(BaseModel):
    rows: list = Field(default_factory=list)


@router.post("/selection-stats")
def selection_stats(body: SelectionRequest, user=Depends(get_current_user)):
    """Statistics for the selected cells. The browser sends the selected values; Python calculates them and nothing is stored."""
    return data_engine.selection_statistics(body.rows)



# ------------------------------------------------------------ quick arithmetic

try:
    from .quick_calc import quick_calculation
except ImportError:
    from quick_calc import quick_calculation


class QuickRequest(BaseModel):
    values: list = Field(default_factory=list)
    operation: str


@router.post("/quick-calc")
def quick_calc(body: QuickRequest, user=Depends(get_current_user)):
    """Quick arithmetic on the cells the user selected. Python calculates; nothing is stored."""
    try:
        return quick_calculation(body.values, body.operation)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error))


# ------------------------------------------------------------- formula answers

try:
    from .formula_engine import calculate as calculate_formula
except ImportError:
    from formula_engine import calculate as calculate_formula


class FormulaRequest(BaseModel):
    file_id: str
    sheet: str = ""
    expression: str
    new_column: str = ""


@router.post("/formula")
def formula(body: FormulaRequest, user=Depends(get_current_user)):
    """
    A formula that uses only cells or blocks gives one answer, which is returned and not saved.
    A formula that uses a whole column gives a new column, which is saved as a step.
    """
    tables, _ = _tables(body.file_id, user.id)
    frame, name, _ = _cleaned_table(tables, body.sheet, body.file_id)

    try:
        answer = calculate_formula(frame, body.expression)
    except (ValueError, KeyError, TypeError) as error:
        raise HTTPException(status_code=422, detail=f"The formula could not be calculated: {error}")

    if answer["scalar"]:
        return {"sheet": name, "answer": answer["value"], "saved": False}

    step = {
        "op": "formula",
        "expression": body.expression,
        "new_column": body.new_column.strip() or "Formula result",
    }
    saved = add_transform(TransformRequest(file_id=body.file_id, sheet=body.sheet, step=step), user)
    return {"sheet": name, "answer": None, "saved": True, **saved}

# ------------------------------------------------------------ borehole row

@router.get("/borehole/{file_id}")
def borehole_row(
    file_id: str,
    sheet: str = "",
    number: int = 1,
    collar: str = "",
    water: str = "",
    user=Depends(get_current_user),
):
    """
    One borehole's row, where number is its row # in the sheet (after cleaning steps).
    When collar and water are given, Python also calculates the groundwater elevation for
    that row: collar elevation minus water level.
    """
    tables, _ = _tables(file_id, user.id)
    frame, name, _ = _cleaned_table(tables, sheet, file_id)

    if number < 1 or number > len(frame):
        raise HTTPException(status_code=404, detail="That row does not exist in this sheet.")

    values = json.loads(frame.iloc[[number - 1]].to_json(orient="records", date_format="iso", default_handler=str))[0]

    result = {
        "sheet": name,
        "number": number,
        "total_rows": int(len(frame)),
        "values": values,
        "elevation": None,
    }

    if collar and water:
        if collar not in values or water not in values:
            raise HTTPException(status_code=422, detail="Those columns are not in this sheet.")

        try:
            collar_value = float(values[collar])
            water_value = float(values[water])
        except (TypeError, ValueError):
            raise HTTPException(status_code=422, detail="The collar elevation and water level must both be numbers for this borehole.")

        result["elevation"] = {
            "collar": collar,
            "water": water,
            "collar_value": collar_value,
            "water_value": water_value,
            "groundwater_elevation": round(collar_value - water_value, 4),
        }

    return result


# ------------------------------------------------------------ visualization

try:
    from .chart_builder import build_chart, detect_schema
except ImportError:
    from chart_builder import build_chart, detect_schema


class ChartRequest(BaseModel):
    file_id: str
    sheet: str = ""
    spec: dict = Field(default_factory=dict)


@router.get("/viz/schema")
def viz_schema(file_id: str, sheet: str = "", user=Depends(get_current_user)):
    """The columns of the cleaned view, with their detected types."""
    tables, _ = _tables(file_id, user.id)
    frame, name, _ = _cleaned_table(tables, sheet, file_id)
    return {"sheet": name, "rows": len(frame), "fields": detect_schema(frame)}


@router.post("/viz/chart")
def viz_chart(body: ChartRequest, user=Depends(get_current_user)):
    """Builds one interactive chart from the cleaned view. Python does the calculation."""
    tables, _ = _tables(body.file_id, user.id)
    frame, name, _ = _cleaned_table(tables, body.sheet, body.file_id)

    try:
        try:
            from .point_labels import apply_point_labels
        except ImportError:
            from point_labels import apply_point_labels

        plain_spec = {key: value for key, value in body.spec.items() if key != "point_label"}
        result = apply_point_labels(frame, body.spec, build_chart(frame, plain_spec))
    except (ValueError, KeyError, TypeError) as error:
        raise HTTPException(status_code=422, detail=str(error))

    return {"sheet": name, **result}


# ------------------------------------------------------- PyVista scientific render

try:
    from .pyvista_render import render_png
except ImportError:
    from pyvista_render import render_png


@router.post("/viz/render3d")
def viz_render3d(body: ChartRequest, user=Depends(get_current_user)):
    """A PyVista off-screen render of the chosen points or surface, returned as a PNG."""
    tables, _ = _tables(body.file_id, user.id)
    frame, name, _ = _cleaned_table(tables, body.sheet, body.file_id)

    try:
        result = render_png(frame, body.spec)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error))
    except Exception as error:
        raise HTTPException(status_code=422, detail=f"PyVista could not render this view: {error}")

    return {"sheet": name, **result}


# ------------------------------------------------------ AI visualization assistant

try:
    from .viz_assistant import interpret as interpret_chart
    from .viz_assistant import propose as propose_chart
    from .viz_assistant import recommendations as chart_recommendations
except ImportError:
    from viz_assistant import interpret as interpret_chart
    from viz_assistant import propose as propose_chart
    from viz_assistant import recommendations as chart_recommendations


class AssistRequest(BaseModel):
    file_id: str
    sheet: str = ""
    question: str = ""


class InterpretRequest(BaseModel):
    file_id: str
    sheet: str = ""
    spec: dict = Field(default_factory=dict)
    question: str = ""


@router.get("/viz/recommendations")
def viz_recommendations(file_id: str, sheet: str = "", user=Depends(get_current_user)):
    """Data checks that help the user choose a chart. Calculated from the cleaned view."""
    tables, _ = _tables(file_id, user.id)
    frame, name, _ = _cleaned_table(tables, sheet, file_id)
    return {
        "sheet": name,
        "rows": len(frame),
        "recommendations": chart_recommendations(detect_schema(frame), len(frame)),
    }


@router.post("/viz/assist")
def viz_assist(body: AssistRequest, user=Depends(get_current_user)):
    """A suggested chart and column assignment for a plain-language request. Python checks every column."""
    tables, _ = _tables(body.file_id, user.id)
    frame, name, _ = _cleaned_table(tables, body.sheet, body.file_id)

    try:
        proposal = propose_chart(detect_schema(frame), body.question)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error))

    return {"sheet": name, **proposal}


@router.post("/viz/interpret")
def viz_interpret(body: InterpretRequest, user=Depends(get_current_user)):
    """Builds the chart in Python, then explains it from its statistics."""
    tables, _ = _tables(body.file_id, user.id)
    frame, name, _ = _cleaned_table(tables, body.sheet, body.file_id)

    try:
        built = build_chart(frame, body.spec)
    except (ValueError, KeyError, TypeError) as error:
        raise HTTPException(status_code=422, detail=str(error))

    explanation = interpret_chart(
        body.spec,
        built["stats"],
        built["warnings"],
        built["rows_used"],
        built["rows_total"],
        body.question,
    )
    return {"sheet": name, **explanation}


# ------------------------------------------------------ chart sent to the chat

try:
    from .chart_export import chart_summary, chart_title
except ImportError:
    from chart_export import chart_summary, chart_title


@router.post("/viz/export")
def viz_export(body: ChartRequest, user=Depends(get_current_user)):
    """The chart as plain text for the AI chat: variables, statistics, gridding check and values, all calculated by Python."""
    tables, _ = _tables(body.file_id, user.id)
    frame, name, _ = _cleaned_table(tables, body.sheet, body.file_id)

    try:
        built = build_chart(frame, body.spec)
    except (ValueError, KeyError, TypeError) as error:
        raise HTTPException(status_code=422, detail=str(error))

    file_name = str(body.spec.get("file_name") or "dataset")

    return {
        "sheet": name,
        "title": chart_title(body.spec, file_name),
        "text": chart_summary(body.spec, built, file_name, name),
        "rows_used": built.get("rows_used", 0),
        "rows_total": built.get("rows_total", 0),
    }
