"""Python data engine for tables (CSV and Excel).

Python reads every row of every sheet, calculates the statistics and returns pages of real
rows. The AI only receives the compact evidence built here, never the raw dataset, so its
context window no longer limits how much of a file can be analysed.

Kept in one module on purpose:
  read_tables          every sheet of a file, as DataFrames with the file's own headers
  profile              per-sheet and per-column statistics, missing values, duplicates
  evidence_for_ai      the compact, verified package sent to the AI
  run_query            filter, group, aggregate and sort (for the Data Explorer and the AI)
  apply_transforms     saved cleaning and shaping steps, applied in order
  calculate_elevation  collar minus water, placed directly after the water column
  borehole_distances   one table per borehole, nearest first
  page_table           one page of rows, with headings and their Excel column letters
  export_csv / excel / json   the same rows in each format
"""

from __future__ import annotations

import io
import hashlib
import json
import os
import re
from collections import OrderedDict
from datetime import datetime
from pathlib import Path

import numpy as np
import pandas as pd

try:
    from .data_operations import OPERATION_OPS, apply_operation, selection_statistics
except ImportError:
    from data_operations import OPERATION_OPS, apply_operation, selection_statistics

TABLE_EXTENSIONS = {".csv", ".xlsx", ".xls"}

# How much profile text one file may add to the AI request.
EVIDENCE_MAX_CHARS = int(os.getenv("EVIDENCE_MAX_CHARS", "30000"))
PREVIEW_ROWS = 10
MAX_PAGE_SIZE = 500
TOP_VALUES = 5
MAX_TEXT_COLUMNS_DETAILED = 30
MAX_COORDINATE_POINTS = 500

# Parsed files are kept briefly so paging through a big sheet does not re-read it every time.
_CACHE: "OrderedDict[tuple, dict]" = OrderedDict()
_CACHE_SIZE = 3


def is_table(filename: str) -> bool:
    return Path(filename).suffix.lower() in TABLE_EXTENSIONS
def content_key(content: bytes) -> tuple:
    """A fingerprint of the file bytes, used as the cache key for parsed tables."""
    return (hashlib.sha256(content).hexdigest(), len(content))

# ------------------------------------------------------------------- reading

def _is_blank(value) -> bool:
    """True for an empty cell: missing, or text that is only spaces."""
    if value is None:
        return True

    if isinstance(value, str):
        return value.strip() == ""

    try:
        return bool(pd.isna(value))
    except (TypeError, ValueError):
        return False


def _is_number(value) -> bool:
    if isinstance(value, (int, float, np.number)) and not isinstance(value, bool):
        return True

    if isinstance(value, str):
        try:
            float(value.replace(",", ""))
            return True
        except ValueError:
            return False

    return False


def _is_text(value) -> bool:
    """Text (or a date) rather than a number. Used to find the first row that holds headers."""
    if isinstance(value, datetime):
        return True

    return isinstance(value, str) and not _is_number(value)


def _coerce_numbers(frame: pd.DataFrame) -> pd.DataFrame:
    """Text columns that hold only numbers become numeric, so statistics and calculations work."""
    for column in frame.columns:
        series = frame[column]

        if series.dtype != object:
            continue

        converted = pd.to_numeric(series, errors="coerce")

        if series.notna().any() and converted.notna().sum() == series.notna().sum():
            frame[column] = converted

    return frame


def _header_row(raw: pd.DataFrame) -> int:
    """
    The header row: the row with the most text cells among the first rows.
    A title row (for example a merged 'WGS 84 COORDINATES') has one or two labels;
    the header row has one for each column.
    """
    best, best_count = 0, 0

    for position in range(min(len(raw), 20)):
        count = sum(1 for value in raw.iloc[position] if _is_text(value) and not _is_blank(value))

        if count > best_count:
            best, best_count = position, count

    return best


def _tidy_frame(raw: pd.DataFrame) -> pd.DataFrame:
    """
    Turns a sheet read without headers into a table, using the sheet's own headers:
      - Cells holding only spaces are treated as empty; fully blank rows are removed.
      - Rows above the header row (titles, notes) are not part of the table.
      - Every column with a header is kept in full, even if it is empty so far.
      - A column with data but no header is kept, named by its Excel letter (for example "Column E").
        Columns that are blank under the header row are removed.
      - Two headers with the same text get " (2)", " (3)" so every column has a unique name.
    Each column keeps its real Excel letter, even when other columns are left out.
    """
    raw = raw.replace(r"^\s*$", np.nan, regex=True)
    raw = raw.dropna(axis=0, how="all").reset_index(drop=True)

    if raw.empty:
        return pd.DataFrame()

    header_position = _header_row(raw)
    headings = list(raw.iloc[header_position])
    body = raw.iloc[header_position + 1:].dropna(axis=0, how="all").reset_index(drop=True)

    keep: list[int] = []
    names: list[str] = []
    letters: dict[str, str] = {}
    seen: set[str] = set()

    for position in range(raw.shape[1]):
        heading = headings[position]
        text = "" if _is_blank(heading) else str(heading).strip()
        has_data = body.iloc[:, position].notna().any()

        if text == "" and not has_data:
            continue

        base = text if text else f"Column {column_letter(position)}"
        name, counter = base, 2

        while name in seen:
            name = f"{base} ({counter})"
            counter += 1

        seen.add(name)
        keep.append(position)
        names.append(name)
        letters[name] = column_letter(position)

    result = body.iloc[:, keep].copy()
    result.columns = names
    result = _coerce_numbers(result)
    result.attrs["letters"] = letters
    return result


def read_tables(content: bytes, filename: str) -> dict:
    """Every sheet of the file as {sheet name: DataFrame}. A CSV has one sheet, named after the file."""
    extension = Path(filename).suffix.lower()

    if extension == ".csv":
        try:
            raw = pd.read_csv(io.BytesIO(content), header=None, dtype=object)
        except UnicodeDecodeError:
            raw = pd.read_csv(io.BytesIO(content), header=None, dtype=object, encoding="latin-1")

        return {Path(filename).stem or "Sheet1": _tidy_frame(raw)}

    if extension in {".xlsx", ".xls"}:
        sheets = pd.read_excel(io.BytesIO(content), sheet_name=None, header=None)
        return {str(name): _tidy_frame(frame) for name, frame in sheets.items()}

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
        "empty_rows": int(_is_blank_frame(frame).all(axis=1).sum()),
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


def evidence_for_ai(content: bytes, filename: str, tables: dict | None = None) -> dict:
    """
    The compact package the AI receives instead of the raw file. Every number comes from
    Python and covers the whole file, not a sample. Kept within EVIDENCE_MAX_CHARS.
    """
    tables = tables if tables is not None else read_tables(content, filename)
    result = profile(tables)

    first_frame = next(iter(tables.values()))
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


# -------------------------------------------------------------- column lookup

def _column(frame: pd.DataFrame, name):
    """
    The frame's own column label that matches name: exact text first, then ignoring case and
    surrounding spaces. Returns the real label, so it works even when the label is not text.
    """
    wanted = str(name).strip()
    labels = list(frame.columns)

    for label in labels:
        if str(label) == wanted:
            return label

    lowered = wanted.lower()

    for label in labels:
        if str(label).strip().lower() == lowered:
            return label

    raise ValueError(f"Column not found: {wanted}")


def _is_blank_frame(frame: pd.DataFrame) -> pd.DataFrame:
    """True for each cell that is missing, or holds only spaces."""
    spaces = frame.astype(str).apply(lambda column: column.str.strip() == "")
    return frame.isna() | spaces


def _blank_series(series: pd.Series) -> pd.Series:
    return series.isna() | (series.astype(str).str.strip() == "")


# ------------------------------------------------------------------- queries
#
# A query is a small plain dictionary, so it can come from the Data Explorer or from the AI:
#   {"filters": [{"column": "Pb_ppm", "op": ">", "value": 50}],
#    "group_by": ["Hole"], "aggregate": [{"column": "Pb_ppm", "function": "mean"}],
#    "columns": ["Hole", "Depth"], "sort": {"column": "Depth", "desc": true}, "limit": 20}
# Python runs it over the whole sheet. Nothing here can change the data.

OPERATORS = {"=", "!=", ">", ">=", "<", "<=", "contains", "not_contains", "is_empty", "not_empty"}
AGGREGATES = {"count", "sum", "mean", "median", "min", "max"}
MAX_QUERY_ROWS = 200
MAX_FILTERS = 8


def _compare(series: pd.Series, op: str, value) -> pd.Series:
    if op in {"contains", "not_contains"}:
        found = series.astype(str).str.lower().str.contains(str(value).lower(), regex=False, na=False)
        return found if op == "contains" else ~found

    if op == "is_empty":
        return _blank_series(series)

    if op == "not_empty":
        return ~_blank_series(series)

    if pd.api.types.is_numeric_dtype(series):
        number = pd.to_numeric(value, errors="coerce")

        if pd.isna(number):
            raise ValueError(f"{value!r} is not a number, but {series.name} holds numbers.")

        values, target = series, float(number)
    elif pd.api.types.is_datetime64_any_dtype(series):
        date = pd.to_datetime(value, errors="coerce")

        if pd.isna(date):
            raise ValueError(f"{value!r} is not a date, but {series.name} holds dates.")

        values, target = series, date
    else:
        values = series.astype(str).str.strip().str.lower()
        target = str(value).strip().lower()

    comparisons = {
        "=": values == target,
        "!=": values != target,
        ">": values > target,
        ">=": values >= target,
        "<": values < target,
        "<=": values <= target,
    }
    return comparisons[op]


def apply_filters(frame: pd.DataFrame, filters: list) -> pd.DataFrame:
    """Keeps the rows that match every filter. Raises ValueError for anything invalid."""
    if len(filters) > MAX_FILTERS:
        raise ValueError(f"At most {MAX_FILTERS} filters are allowed.")

    result = frame

    for item in filters:
        op = str(item.get("op", "")).strip()

        if op not in OPERATORS:
            raise ValueError(f"Unknown operator: {op}")

        column = _column(result, item.get("column", ""))
        mask = _compare(result[column], op, item.get("value", "")).fillna(False).astype(bool)
        result = result[mask]

    return result


def _aggregate(frame: pd.DataFrame, group_by: list, aggregates: list) -> pd.DataFrame:
    """Each aggregate becomes one output column. Without group_by, the result is a single row."""
    specs: dict[str, tuple] = {}

    for item in aggregates:
        function = str(item.get("function", "")).lower()

        if function not in AGGREGATES:
            raise ValueError(f"Unknown function: {function}")

        if item.get("column"):
            column = _column(frame, item["column"])
            specs[f"{function}({column})"] = (column, function)
        elif function == "count":
            specs["count"] = (None, "count")
        else:
            raise ValueError(f"{function} needs a column.")

    if not specs:
        specs["count"] = (None, "count")

    if not group_by:
        row = {}

        for label, (column, function) in specs.items():
            row[label] = len(frame) if column is None else frame[column].agg(function)

        return pd.DataFrame([row])

    grouped = frame.groupby(group_by, dropna=False)
    parts = {}

    for label, (column, function) in specs.items():
        parts[label] = grouped.size() if column is None else grouped[column].agg(function)

    return pd.DataFrame(parts).reset_index()


def run_query(frame: pd.DataFrame, plan: dict, max_rows: int = MAX_QUERY_ROWS) -> dict:
    """Filter, group, aggregate, sort and limit. Returns real rows plus how many matched."""
    if not isinstance(plan, dict):
        raise ValueError("The query must be an object.")

    result = apply_filters(frame, plan.get("filters") or [])
    matched = int(len(result))

    group_by = [_column(result, name) for name in (plan.get("group_by") or [])]
    aggregates = plan.get("aggregate") or []

    if group_by or aggregates:
        result = _aggregate(result, group_by, aggregates)
    elif plan.get("columns"):
        result = result[[_column(result, name) for name in plan["columns"]]]

    sort = plan.get("sort") or {}

    if sort.get("column"):
        label = _column(result, sort["column"])
        result = result.sort_values(label, ascending=not sort.get("desc", False), na_position="last", kind="stable")

    limit = max(1, min(int(plan.get("limit") or max_rows), max_rows))
    window = result.head(limit)

    return {
        "columns": [str(column) for column in window.columns],
        "rows": json.loads(window.to_json(orient="values", date_format="iso", default_handler=str)),
        "matched_rows": matched,
        "result_rows": int(len(result)),
        "returned_rows": int(len(window)),
        "source_rows": int(len(frame)),
    }


# ------------------------------------------------------------- clean & shape
#
# A transform is a small plain dictionary, saved in order per file and sheet, so cleaning and
# shaping survive a logout, a page refresh, or the backend restarting. The stored file itself
# is never changed: apply_transforms rebuilds the cleaned table from the original every time.

TRANSFORM_OPS = {
    "drop_column", "drop_empty_columns", "rename_column", "drop_duplicates", "drop_empty_rows",
    "drop_rows_with_only", "fill_missing", "cast_type", "calculate_elevation",
    "calculate", "convert_units", "running", "flag", "charge_balance", "hardness", "to_utm", "drop_rows",
}
FILL_METHODS = {"mean", "median", "mode", "zero", "value"}
CAST_TYPES = {"number", "text", "date"}
MAX_TRANSFORMS = 100


def _to_number(value, column) -> float:
    number = pd.to_numeric(value, errors="coerce")

    if pd.isna(number):
        raise ValueError(f'"{value}" is not a number, so it cannot fill {column}.')

    return float(number)


def _fill_value(series: pd.Series, method: str, value):
    if method == "zero":
        return 0

    if method == "value":
        return value

    if method == "mode":
        modes = series.mode(dropna=True)
        return modes.iloc[0] if len(modes) else None

    numbers = pd.to_numeric(series, errors="coerce").dropna()

    if numbers.empty:
        raise ValueError(f"{series.name} has no numbers to take a {method} from.")

    return float(numbers.mean() if method == "mean" else numbers.median())


def apply_transform(frame: pd.DataFrame, step: dict) -> pd.DataFrame:
    """One cleaning or shaping step. Raises ValueError with a plain-language reason."""
    op = step.get("op")

    if op not in TRANSFORM_OPS:
        raise ValueError(f"Unknown step: {op}")

    if op == "drop_column":
        names = step.get("columns") or ([step["column"]] if step.get("column") else [])

        if not names:
            raise ValueError("No columns were chosen.")

        return frame.drop(columns=[_column(frame, name) for name in names])

    if op == "drop_rows_with_only":
        chosen_names = step.get("columns") or []

        if not chosen_names:
            raise ValueError("No columns were chosen.")

        chosen = [_column(frame, name) for name in chosen_names]

        # "incomplete": delete any row with a blank in one of the chosen columns.
        if step.get("mode", "only_these") == "incomplete":
            return frame[~_is_blank_frame(frame[chosen]).any(axis=1)].reset_index(drop=True)

        # "only_these": delete rows where the chosen columns have values and every other column is blank.
        others = [column for column in frame.columns if column not in chosen]

        if not others:
            raise ValueError("Every column is chosen, so no row can be checked.")

        holds_chosen = ~_is_blank_frame(frame[chosen]).all(axis=1)
        holds_others = ~_is_blank_frame(frame[others]).all(axis=1)
        return frame[~(holds_chosen & ~holds_others)].reset_index(drop=True)

    if op == "drop_empty_columns":
        keep = ~_is_blank_frame(frame).all(axis=0).to_numpy()
        return frame.loc[:, keep]

    if op == "rename_column":
        to = str(step.get("to", "")).strip()

        if not to:
            raise ValueError("The new column name is empty.")

        source = _column(frame, step["column"])

        if any(str(label) == to for label in frame.columns if label != source):
            raise ValueError(f'A column named "{to}" already exists.')

        return frame.rename(columns={source: to})

    if op == "drop_duplicates":
        columns = [_column(frame, name) for name in step.get("columns") or []] or None
        return frame.drop_duplicates(subset=columns).reset_index(drop=True)

    if op == "drop_empty_rows":
        columns = [_column(frame, name) for name in step.get("columns") or []]
        blank = _is_blank_frame(frame[columns] if columns else frame)
        return frame[~blank.all(axis=1)].reset_index(drop=True)

    if op == "fill_missing":
        method = step.get("method", "value")

        if method not in FILL_METHODS:
            raise ValueError(f"Unknown fill method: {method}")

        column = _column(frame, step["column"])
        result = frame.copy()
        fill = _fill_value(result[column], method, step.get("value"))

        if method == "value" and pd.api.types.is_numeric_dtype(result[column]):
            fill = _to_number(fill, column)

        result[column] = result[column].fillna(fill)
        return result

    if op == "cast_type":
        kind = step.get("type")

        if kind not in CAST_TYPES:
            raise ValueError(f"Unknown type: {kind}")

        column = _column(frame, step["column"])
        result = frame.copy()

        if kind == "number":
            result[column] = pd.to_numeric(result[column], errors="coerce")
        elif kind == "date":
            result[column] = pd.to_datetime(result[column], errors="coerce")
        else:
            result[column] = result[column].astype(str).replace("nan", "")

        return result

    if op == "calculate_elevation":
        return calculate_elevation(frame, step["collar_column"], step["water_column"], step.get("new_column", "Elevation"))

    if op in OPERATION_OPS:
        return apply_operation(frame, step)

    raise ValueError(f"Unknown step: {op}")


def apply_transforms(frame: pd.DataFrame, steps: list) -> tuple:
    """Every saved step, in order. A step that no longer applies (a column since removed, say)
    is skipped and reported, instead of breaking the whole table."""
    result = frame
    skipped = []

    for step in (steps or [])[:MAX_TRANSFORMS]:
        try:
            result = apply_transform(result, step)
        except (ValueError, KeyError, TypeError) as error:
            skipped.append({"step": step, "reason": str(error)})

    return result, skipped


# --------------------------------------------------------------- elevation

COLLAR_PATTERN = re.compile(r"(collar|ground|surface|top.?of.?casing|\btoc\b).*elev|elev.*(collar|ground|surface)", re.IGNORECASE)
WATER_PATTERN = re.compile(r"water.?level|depth.?to.?water|\bdtw\b|water.?depth", re.IGNORECASE)


def detect_columns(frame: pd.DataFrame, pattern: "re.Pattern") -> list:
    """Numeric columns whose name matches a pattern."""
    return [str(column) for column in frame.columns if pattern.search(str(column)) and pd.api.types.is_numeric_dtype(frame[column])]


def detect_elevation_columns(frame: pd.DataFrame) -> dict:
    return {"collar_candidates": detect_columns(frame, COLLAR_PATTERN), "water_candidates": detect_columns(frame, WATER_PATTERN)}


def calculate_elevation(frame: pd.DataFrame, collar_column: str, water_column: str, new_column: str = "Elevation") -> pd.DataFrame:
    """
    Adds new_column = collar minus water, placed directly after the water column.
    A row with a missing value in either column is left blank. If a column named new_column
    already exists, it is replaced and moved to the new position.
    """
    collar = _column(frame, collar_column)
    water = _column(frame, water_column)

    if new_column in (str(collar), str(water)):
        raise ValueError("The elevation column cannot be the collar or water column.")

    collar_values = pd.to_numeric(frame[collar], errors="coerce")
    water_values = pd.to_numeric(frame[water], errors="coerce")

    if collar_values.isna().all():
        raise ValueError(f"{collar} has no numeric values.")

    if water_values.isna().all():
        raise ValueError(f"{water} has no numeric values.")

    result = frame.drop(columns=[new_column]) if new_column in frame.columns else frame.copy()
    position = list(result.columns).index(water) + 1
    result.insert(position, new_column, collar_values - water_values)
    return result


# -------------------------------------------------------------- coordinates

LAT_PATTERN = re.compile(r"(?<![a-z])lat(itude)?(?![a-z])", re.IGNORECASE)
LON_PATTERN = re.compile(r"(?<![a-z])(lon|lng|long|longitude)(?![a-z])", re.IGNORECASE)
EASTING_PATTERN = re.compile(r"(?<![a-z])east(ing)?(?![a-z])", re.IGNORECASE)
NORTHING_PATTERN = re.compile(r"(?<![a-z])north(ing)?(?![a-z])", re.IGNORECASE)
ID_PATTERN = re.compile(r"hole|borehole|(?<![a-z])bh(?![a-z])|well|site|station", re.IGNORECASE)


def detect_coordinate_columns(frame: pd.DataFrame) -> dict:
    """What looks usable for comparing borehole locations: an id column, and either
    latitude/longitude or easting/northing (projected, e.g. UTM metres)."""
    id_matches = [str(column) for column in frame.columns if ID_PATTERN.search(str(column))]

    return {
        "id_candidates": id_matches or [str(frame.columns[0])],
        "lat_candidates": detect_columns(frame, LAT_PATTERN),
        "lon_candidates": detect_columns(frame, LON_PATTERN),
        "easting_candidates": detect_columns(frame, EASTING_PATTERN),
        "northing_candidates": detect_columns(frame, NORTHING_PATTERN),
    }


def _haversine_m(lat1, lon1, lat2, lon2):
    radius = 6371000.0
    p1, p2 = np.radians(lat1), np.radians(lat2)
    dp, dl = np.radians(lat2 - lat1), np.radians(lon2 - lon1)
    a = np.sin(dp / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(dl / 2) ** 2
    return radius * 2 * np.arcsin(np.sqrt(np.clip(a, 0, 1)))


def borehole_distances(frame: pd.DataFrame, id_column: str, x_column: str, y_column: str, kind: str = "latlon") -> dict:
    """
    One table per borehole: every other borehole with its distance in metres, nearest first.
    Each borehole appears once in each table, and never in its own table.
    kind="latlon": x/y are longitude/latitude.
    kind="projected": x/y are already in metres (for example UTM Easting/Northing).
    """
    id_col = _column(frame, id_column)
    x_col = _column(frame, x_column)
    y_col = _column(frame, y_column)

    points = frame[[id_col, x_col, y_col]].copy()
    points[x_col] = pd.to_numeric(points[x_col], errors="coerce")
    points[y_col] = pd.to_numeric(points[y_col], errors="coerce")
    points = points.dropna().drop_duplicates(subset=[id_col], keep="first")

    if len(points) < 2:
        raise ValueError("At least two boreholes with numeric coordinates are needed.")

    if len(points) > MAX_COORDINATE_POINTS:
        raise ValueError(f"Too many points ({len(points)}); filter to under {MAX_COORDINATE_POINTS} first.")

    ids = points[id_col].astype(str).str.strip().tolist()
    x = points[x_col].to_numpy(dtype=float)
    y = points[y_col].to_numpy(dtype=float)
    n = len(ids)

    if kind == "latlon":
        def distance(i: int, j: int) -> float:
            return float(_haversine_m(y[i], x[i], y[j], x[j]))
    else:
        def distance(i: int, j: int) -> float:
            return float(np.hypot(x[i] - x[j], y[i] - y[j]))

    tables = []

    for i in range(n):
        neighbours = sorted(
            ({"hole": ids[j], "distance_m": round(distance(i, j), 2)} for j in range(n) if j != i),
            key=lambda row: row["distance_m"],
        )
        tables.append({"hole": ids[i], "x": float(x[i]), "y": float(y[i]), "neighbours": neighbours})

    return {"unit": "metres", "count": n, "tables": tables}


# -------------------------------------------------------------------- paging

def column_letter(position: int) -> str:
    """Excel column letter for a zero-based position: 0 -> A, 25 -> Z, 26 -> AA."""
    letters = ""
    number = position + 1

    while number:
        number, remainder = divmod(number - 1, 26)
        letters = chr(65 + remainder) + letters

    return letters


def _headings(frame: pd.DataFrame, source: pd.DataFrame | None = None) -> list:
    """Each heading as Python reads it: its Excel column letter, its type and how many cells hold a value."""
    letters = (source if source is not None else frame).attrs.get("letters", {})
    headings = []

    for position, column in enumerate(frame.columns):
        if pd.api.types.is_numeric_dtype(frame[column]):
            kind = "number"
        elif pd.api.types.is_datetime64_any_dtype(frame[column]):
            kind = "date"
        else:
            kind = "text"

        headings.append({
            "letter": letters.get(str(column)) or column_letter(position),
            "name": str(column),
            "type": kind,
            "filled": int(frame[column].notna().sum()),
        })

    return headings


def _filtered(frame: pd.DataFrame, search: str, sort: str, descending: bool, filters: list | None = None) -> pd.DataFrame:
    result = apply_filters(frame, filters or [])

    needle = search.strip()
    matched = _column_named(result, needle) if needle else None

    # Several names separated by commas: every name must be a column, or the text is searched as usual.
    if matched is None and needle and "," in needle:
        parts = [part.strip() for part in needle.split(",") if part.strip()]
        found = [_column_named(result, part) for part in parts]

        if parts and all(label is not None for label in found):
            matched = list(dict.fromkeys(found))

    if matched is not None:
        # The search text names columns: return those columns only, for every row.
        result = result[matched if isinstance(matched, list) else [matched]]
    elif needle:
        lowered = needle.lower()
        text = result.astype(str).apply(lambda column: column.str.lower().str.contains(lowered, regex=False, na=False))
        result = result[text.any(axis=1)]

    if sort and sort in {str(column) for column in result.columns}:
        label = _column(result, sort)

        def sort_key(value):
            # Numbers first (numeric text counts as a number), then text. Blanks go last.
            # Sorting this way means a column that mixes numbers and text cannot raise an error.
            if value is None or (isinstance(value, str) and value.strip() == ""):
                return (2, 0.0, "")
            if not isinstance(value, str) and pd.isna(value):
                return (2, 0.0, "")
            try:
                return (0, float(value), "")
            except (TypeError, ValueError):
                return (1, 0.0, str(value).lower())

        keys = [sort_key(value) for value in result[label].tolist()]
        filled = sorted((i for i, key in enumerate(keys) if key[0] != 2), key=lambda i: keys[i])
        blank = [i for i, key in enumerate(keys) if key[0] == 2]

        if descending:
            filled.reverse()

        result = result.iloc[filled + blank]

    return result


def page_table(
    frame: pd.DataFrame,
    page: int,
    page_size: int,
    search: str = "",
    sort: str = "",
    descending: bool = False,
    filters: list | None = None,
) -> dict:
    page_size = max(1, min(page_size, MAX_PAGE_SIZE))
    result = _filtered(frame, search, sort, descending, filters)
    total = int(len(result))
    pages = max(1, -(-total // page_size))
    page = max(1, min(page, pages))
    start = (page - 1) * page_size
    window = result.iloc[start:start + page_size]

    return {
        "columns": [str(column) for column in result.columns],
        "headings": _headings(result, frame),
        "rows": json.loads(window.to_json(orient="values", date_format="iso", default_handler=str)),
        "row_ids": [int(label) for label in window.index],
        "first_row_number": start + 1,
        "page": page,
        "pages": pages,
        "page_size": page_size,
        "total_rows": total,
        "all_rows": int(len(frame)),
    }


def export_csv(frame: pd.DataFrame, search: str = "", sort: str = "", descending: bool = False, filters: list | None = None) -> str:
    return _filtered(frame, search, sort, descending, filters).to_csv(index=False)


def export_excel(frame: pd.DataFrame, search: str = "", sort: str = "", descending: bool = False, filters: list | None = None) -> bytes:
    buffer = io.BytesIO()
    _filtered(frame, search, sort, descending, filters).to_excel(buffer, index=False)
    return buffer.getvalue()


def export_json(frame: pd.DataFrame, search: str = "", sort: str = "", descending: bool = False, filters: list | None = None) -> str:
    return _filtered(frame, search, sort, descending, filters).to_json(orient="records", date_format="iso", default_handler=str)


# ------------------------------------------------------------ chat attachments

ATTACHMENT_MAX_CHARS = int(os.getenv("ATTACHMENT_MAX_CHARS", "40000"))


def view_rows(frame: pd.DataFrame, search: str = "", sort: str = "", descending: bool = False, filters: list | None = None) -> pd.DataFrame:
    """The rows the Data Explorer is showing: after filters, search and sort (all rows, not one page)."""
    return _filtered(frame, search, sort, descending, filters)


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


def _column_named(frame: pd.DataFrame, name: str):
    """The column whose name equals name (ignoring capitals and spaces at the ends), or None."""
    wanted = name.strip().lower()

    for label in frame.columns:
        if str(label).strip().lower() == wanted:
            return label

    return None
