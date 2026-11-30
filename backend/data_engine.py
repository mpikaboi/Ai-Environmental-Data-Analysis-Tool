"""Python data engine for tables (CSV and Excel).

Python reads every row of every sheet, calculates the statistics and returns pages of real
rows. The AI only receives the compact evidence built here, never the raw dataset, so its
context window no longer limits how much of a file can be analysed.

Kept in one small module on purpose:
  read_tables      every sheet of a file, as DataFrames
  profile          per-sheet and per-column statistics, missing values, duplicates
  evidence_for_ai  the compact, verified package sent to the AI
  page_table       one page of rows with search and sorting (for the Data Explorer)
  export_csv       the same rows as CSV text
"""

from __future__ import annotations

import io
import json
import os
from collections import OrderedDict
from pathlib import Path

import pandas as pd

TABLE_EXTENSIONS = {".csv", ".xlsx", ".xls"}

# How much profile text one file may add to the AI request.
EVIDENCE_MAX_CHARS = int(os.getenv("EVIDENCE_MAX_CHARS", "30000"))
PREVIEW_ROWS = 10
MAX_PAGE_SIZE = 500
TOP_VALUES = 5
MAX_TEXT_COLUMNS_DETAILED = 30

# Parsed files are kept briefly so paging through a big sheet does not re-read it every time.
_CACHE: "OrderedDict[tuple, dict]" = OrderedDict()
_CACHE_SIZE = 3


def is_table(filename: str) -> bool:
    return Path(filename).suffix.lower() in TABLE_EXTENSIONS


# ------------------------------------------------------------------- reading

def read_tables(content: bytes, filename: str) -> dict:
    """Every sheet of the file as {sheet name: DataFrame}. A CSV has one sheet, named after the file."""
    extension = Path(filename).suffix.lower()

    if extension == ".csv":
        try:
            frame = pd.read_csv(io.BytesIO(content))
        except UnicodeDecodeError:
            frame = pd.read_csv(io.BytesIO(content), encoding="latin-1")

        return {Path(filename).stem or "Sheet1": frame}

    if extension in {".xlsx", ".xls"}:
        return {str(name): frame for name, frame in pd.read_excel(io.BytesIO(content), sheet_name=None).items()}

    raise ValueError(f"{extension or 'This'} files are not tables.")


def cached_tables(key: tuple, content_loader, filename: str) -> dict:
    """read_tables with a small cache. key identifies the file version, content_loader fetches the bytes."""
    if key in _CACHE:
        _CACHE.move_to_end(key)
        return _CACHE[key]

    tables = read_tables(content_loader(), filename)
    _CACHE[key] = tables

    while len(_CACHE) > _CACHE_SIZE:
        _CACHE.popitem(last=False)

    return tables


def forget(file_id: str) -> None:
    for key in [key for key in _CACHE if key and key[0] == file_id]:
        _CACHE.pop(key, None)


# ----------------------------------------------------------------- profiling

def _number(value):
    """A plain Python number, or None for missing values."""
    try:
        if pd.isna(value):
            return None
    except (TypeError, ValueError):
        return None

    number = float(value)
    return int(number) if number.is_integer() and abs(number) < 1e15 else round(number, 6)


def _column_profile(series: pd.Series, detailed_text: bool) -> dict:
    total = len(series)
    missing = int(series.isna().sum())
    info = {
        "name": str(series.name),
        "type": str(series.dtype),
        "missing": missing,
        "missing_percent": round(100 * missing / total, 2) if total else 0,
        "unique": int(series.nunique(dropna=True)),
    }

    if pd.api.types.is_bool_dtype(series):
        return info

    if pd.api.types.is_numeric_dtype(series):
        values = series.dropna()

        if len(values):
            quartiles = values.quantile([0.25, 0.5, 0.75])
            info.update({
                "min": _number(values.min()),
                "q1": _number(quartiles.iloc[0]),
                "median": _number(quartiles.iloc[1]),
                "q3": _number(quartiles.iloc[2]),
                "max": _number(values.max()),
                "mean": _number(values.mean()),
                "std": _number(values.std()) if len(values) > 1 else None,
                "sum": _number(values.sum()),
            })

        return info

    if pd.api.types.is_datetime64_any_dtype(series):
        values = series.dropna()

        if len(values):
            info.update({"earliest": str(values.min()), "latest": str(values.max())})

        return info

    if detailed_text:
        counts = series.dropna().astype(str).value_counts().head(TOP_VALUES)
        info["top_values"] = {str(value)[:60]: int(count) for value, count in counts.items()}

    return info


def profile_sheet(name: str, frame: pd.DataFrame) -> dict:
    text_columns = [column for column in frame.columns if not pd.api.types.is_numeric_dtype(frame[column])]
    detailed = set(text_columns[:MAX_TEXT_COLUMNS_DETAILED])

    try:
        duplicates = int(frame.duplicated().sum())
    except TypeError:  # unhashable cell values
        duplicates = None

    return {
        "sheet": name,
        "rows": int(len(frame)),
        "columns": int(len(frame.columns)),
        "duplicate_rows": duplicates,
        "empty_rows": int(frame.isna().all(axis=1).sum()),
        "column_profiles": [_column_profile(frame[column], column in detailed) for column in frame.columns],
    }


def profile(tables: dict) -> dict:
    sheets = [profile_sheet(name, frame) for name, frame in tables.items()]

    return {
        "sheet_count": len(sheets),
        "total_rows": sum(sheet["rows"] for sheet in sheets),
        "sheets": sheets,
    }


# -------------------------------------------------------------- AI evidence

def _preview(frame: pd.DataFrame) -> list:
    return json.loads(frame.head(PREVIEW_ROWS).to_json(orient="records", date_format="iso", default_handler=str))


def evidence_for_ai(content: bytes, filename: str) -> dict:
    """
    The compact package the AI receives instead of the raw file. Every number comes from
    Python and covers the whole file, not a sample. Kept within EVIDENCE_MAX_CHARS.
    """
    tables = read_tables(content, filename)
    result = profile(tables)

    first_name, first_frame = next(iter(tables.items()))
    first = result["sheets"][0]

    evidence = {
        "filename": filename,
        "type": Path(filename).suffix.lower(),
        "source": "Calculated by Python over every row of every sheet. Not a sample.",
        "sheet_names": list(tables),
        "sheet_count": result["sheet_count"],
        "total_rows": result["total_rows"],
        # Kept for compatibility with the earlier response shape (first sheet).
        "rows": first["rows"],
        "columns": first["columns"],
        "column_names": [str(column) for column in first_frame.columns],
        "sheets": result["sheets"],
        "preview": {name: _preview(frame) for name, frame in tables.items()},
        "note": (
            "Only the first rows of each sheet are shown as a preview. "
            "Use the statistics for whole-file answers and do not invent rows that are not shown."
        ),
    }

    # Stay within budget: drop detail from the widest sheets first, then the previews.
    def size() -> int:
        return len(json.dumps(evidence, default=str))

    if size() > EVIDENCE_MAX_CHARS:
        for sheet in evidence["sheets"]:
            for column in sheet["column_profiles"]:
                column.pop("top_values", None)

    if size() > EVIDENCE_MAX_CHARS:
        evidence["preview"] = {name: rows[:3] for name, rows in evidence["preview"].items()}

    if size() > EVIDENCE_MAX_CHARS:
        evidence["preview"] = {}

        for sheet in evidence["sheets"]:
            sheet["column_profiles"] = [
                {key: column[key] for key in ("name", "type", "missing", "min", "median", "max", "mean") if key in column}
                for column in sheet["column_profiles"]
            ]

        evidence["note"] += " Detail was reduced to fit; ask about specific columns for more."

    return evidence


# -------------------------------------------------------------------- paging

def _filtered(frame: pd.DataFrame, search: str, sort: str, descending: bool) -> pd.DataFrame:
    result = frame

    if search.strip():
        needle = search.strip().lower()
        text = result.astype(str).apply(lambda column: column.str.lower().str.contains(needle, regex=False, na=False))
        result = result[text.any(axis=1)]

    if sort and sort in {str(column) for column in result.columns}:
        column = next(column for column in result.columns if str(column) == sort)
        result = result.sort_values(column, ascending=not descending, na_position="last", kind="stable")

    return result


def page_table(frame: pd.DataFrame, page: int, page_size: int, search: str = "", sort: str = "", descending: bool = False) -> dict:
    page_size = max(1, min(page_size, MAX_PAGE_SIZE))
    result = _filtered(frame, search, sort, descending)
    total = int(len(result))
    pages = max(1, -(-total // page_size))
    page = max(1, min(page, pages))
    start = (page - 1) * page_size
    window = result.iloc[start:start + page_size]

    return {
        "columns": [str(column) for column in result.columns],
        "rows": json.loads(window.to_json(orient="values", date_format="iso", default_handler=str)),
        "first_row_number": start + 1,
        "page": page,
        "pages": pages,
        "page_size": page_size,
        "total_rows": total,
        "all_rows": int(len(frame)),
    }


def export_csv(frame: pd.DataFrame, search: str = "", sort: str = "", descending: bool = False) -> str:
    return _filtered(frame, search, sort, descending).to_csv(index=False)
