"""
Calculated columns, unit conversions, flags and selection statistics.

Every operation here is a saved step, applied by data_engine.apply_transforms in order.
  - The stored file is never changed. Each step adds a column to the cleaned view.
  - Checks add a flag column. Nothing is deleted.
  - Python does every calculation. The browser and the AI never calculate values.
  - A new column never overwrites an existing one. A name clash is reported instead.

This module does not import data_engine, to avoid a circular import. The small helpers
it needs are repeated here on purpose.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

try:
    from .formula_engine import evaluate as evaluate_formula
except ImportError:
    from formula_engine import evaluate as evaluate_formula

OPERATION_OPS = {"calculate", "convert_units", "running", "flag", "charge_balance", "hardness", "to_utm", "formula", "drop_rows"}
FLAG_RULES = {"range", "outlier", "guideline", "duplicate", "zambia_bounds", "date_order"}
FLAG_TEXT = "Check"

# Approximate national bounds of Zambia, in decimal degrees.
ZAMBIA_LAT = (-18.1, -8.1)
ZAMBIA_LON = (21.9, 33.8)

MAX_STAT_COLUMNS = 50


# ----------------------------------------------------------------- helpers

def _column(frame: pd.DataFrame, name):
    """The frame's own column label matching name: exact text first, then ignoring case and spaces."""
    wanted = str(name).strip()

    for label in frame.columns:
        if str(label) == wanted:
            return label

    lowered = wanted.lower()

    for label in frame.columns:
        if str(label).strip().lower() == lowered:
            return label

    raise ValueError(f"Column not found: {wanted}")


def _numbers(frame: pd.DataFrame, label) -> pd.Series:
    return pd.to_numeric(frame[label], errors="coerce")


def _blank(series: pd.Series) -> pd.Series:
    return series.isna() | (series.astype(str).str.strip() == "")


def _blank_frame(frame: pd.DataFrame) -> pd.DataFrame:
    return frame.isna() | frame.astype(str).apply(lambda column: column.str.strip() == "")


def _name(step: dict, default: str) -> str:
    name = str(step.get("new_column") or default).strip()

    if not name:
        raise ValueError("The new column needs a name.")

    return name


def _place(frame: pd.DataFrame, name: str, values: pd.Series, after=None) -> pd.DataFrame:
    """Adds a column after another column, or at the end. Refuses to overwrite an existing column."""
    if name in {str(label) for label in frame.columns}:
        raise ValueError(f'A column named "{name}" already exists. Choose another name.')

    result = frame.copy()
    position = len(result.columns) if after is None else list(result.columns).index(after) + 1
    result.insert(position, name, values)
    return result


def _column_letter(position: int) -> str:
    letters = ""
    number = position + 1

    while number:
        number, remainder = divmod(number - 1, 26)
        letters = chr(65 + remainder) + letters

    return letters


def _number(value):
    if value is None or pd.isna(value):
        return None

    return round(float(value), 6)


# -------------------------------------------------------------- operations

def _calculate(frame: pd.DataFrame, step: dict) -> pd.DataFrame:
    """Column (+ − × ÷) column, or column (+ − × ÷) a number, row by row."""
    a_label = _column(frame, step.get("column", ""))
    a = _numbers(frame, a_label)

    if step.get("other_column"):
        other_label = _column(frame, step["other_column"])
        b = _numbers(frame, other_label)
        operand = str(other_label)
    elif step.get("constant") is not None:
        constant = float(step["constant"])
        b = pd.Series(constant, index=frame.index)
        operand = f"{constant:g}"
    else:
        raise ValueError("Choose a second column or enter a number.")

    operator = step.get("operator")

    if operator not in {"+", "-", "*", "/"}:
        raise ValueError("Choose +, −, × or ÷.")

    values = {
        "+": a + b,
        "-": a - b,
        "*": a * b,
        "/": a / b.replace(0, np.nan),
    }[operator]

    return _place(frame, _name(step, f"{a_label} {operator} {operand}"), values, after=a_label)


def _convert(frame: pd.DataFrame, step: dict) -> pd.DataFrame:
    """value × factor + offset, placed after the source column."""
    label = _column(frame, step.get("column", ""))

    if step.get("factor") is None:
        raise ValueError("Enter a conversion factor.")

    factor = float(step["factor"])
    offset = float(step.get("offset") or 0)
    values = _numbers(frame, label) * factor + offset

    return _place(frame, _name(step, f"{label} (converted)"), values, after=label)


def _running(frame: pd.DataFrame, step: dict) -> pd.DataFrame:
    """Running total, or rolling mean over a window of rows. Row order is the order in the file."""
    label = _column(frame, step.get("column", ""))
    numbers = _numbers(frame, label)
    method = step.get("method")

    if method == "cumulative":
        values = numbers.cumsum()
        default = f"{label} running total"
    elif method == "rolling_mean":
        window = int(step.get("window") or 0)

        if not 2 <= window <= 365:
            raise ValueError("The window must be between 2 and 365 rows.")

        values = numbers.rolling(window, min_periods=window).mean()
        default = f"{label} rolling mean ({window} rows)"
    else:
        raise ValueError("Choose a running total or a rolling mean.")

    return _place(frame, _name(step, default), values, after=label)


def _date_flags(frame: pd.DataFrame, label, max_gap_days: int) -> pd.Series:
    """True where a date is earlier than the row above it, or more than max_gap_days after it."""
    dates = pd.to_datetime(frame[label], errors="coerce")
    valid = dates.dropna()
    previous = valid.shift(1)
    out_of_order = valid < previous
    large_gap = (valid - previous).dt.days > max_gap_days

    mask = pd.Series(False, index=frame.index)
    mask.loc[valid.index] = (out_of_order | large_gap).to_numpy()
    return mask


def _flag_mask(frame: pd.DataFrame, label, rule: str, step: dict) -> pd.Series:
    if rule == "duplicate":
        return frame[label].duplicated(keep=False) & ~_blank(frame[label])

    if rule == "date_order":
        return _date_flags(frame, label, int(step.get("max_gap_days") or 31))

    numbers = _numbers(frame, label)

    if numbers.notna().sum() == 0:
        raise ValueError(f"{label} has no numbers to check.")

    if rule == "range":
        low, high = step.get("min"), step.get("max")

        if low is None and high is None:
            raise ValueError("Enter a minimum, a maximum or both.")

        mask = pd.Series(False, index=frame.index)

        if low is not None:
            mask |= numbers < float(low)

        if high is not None:
            mask |= numbers > float(high)

        return mask & numbers.notna()

    if rule == "outlier":
        k = float(step.get("k") or 1.5)
        q1, q3 = numbers.quantile(0.25), numbers.quantile(0.75)
        spread = q3 - q1
        outside = (numbers < q1 - k * spread) | (numbers > q3 + k * spread)
        return outside & numbers.notna()

    if rule == "guideline":
        if step.get("limit") is None:
            raise ValueError("Enter the guideline limit.")

        limit = float(step["limit"])
        beyond = numbers < limit if step.get("direction") == "below" else numbers > limit
        return beyond & numbers.notna()

    raise ValueError("Unknown check.")


def _flag(frame: pd.DataFrame, step: dict) -> pd.DataFrame:
    """Adds a flag column that says "Check" on rows to review. No row is removed."""
    rule = step.get("rule")

    if rule not in FLAG_RULES:
        raise ValueError("Choose a check.")

    if rule == "zambia_bounds":
        lon = _numbers(frame, _column(frame, step.get("longitude_column", "")))
        lat = _numbers(frame, _column(frame, step.get("latitude_column", "")))
        known = lon.notna() & lat.notna()
        inside = lon.between(*ZAMBIA_LON) & lat.between(*ZAMBIA_LAT)
        mask = known & ~inside
        default = "Flag: outside Zambia"
    else:
        label = _column(frame, step.get("column", ""))
        mask = _flag_mask(frame, label, rule, step)
        default = f"Flag: {rule.replace('_', ' ')} {label}"

    flags = pd.Series(np.where(mask.to_numpy(), FLAG_TEXT, ""), index=frame.index, dtype=object)
    return _place(frame, _name(step, default), flags)


def _charge_balance(frame: pd.DataFrame, step: dict) -> pd.DataFrame:
    """100 × (Σ cations − Σ anions) ÷ (Σ cations + Σ anions). Both in meq/L. A row needs every value."""
    cations = [_numbers(frame, _column(frame, name)) for name in step.get("cations") or []]
    anions = [_numbers(frame, _column(frame, name)) for name in step.get("anions") or []]

    if not cations or not anions:
        raise ValueError("Choose at least one cation and one anion.")

    cation_sum = sum(cations)
    anion_sum = sum(anions)
    total = cation_sum + anion_sum
    error = 100 * (cation_sum - anion_sum) / total.replace(0, np.nan)

    return _place(frame, _name(step, "Charge balance error (%)"), error)


def _hardness(frame: pd.DataFrame, step: dict) -> pd.DataFrame:
    """Total hardness as CaCO3, from calcium and magnesium in mg/L: 2.497 × Ca + 4.118 × Mg."""
    calcium = _numbers(frame, _column(frame, step.get("calcium", "")))
    magnesium = _numbers(frame, _column(frame, step.get("magnesium", "")))
    values = 2.497 * calcium + 4.118 * magnesium

    return _place(frame, _name(step, "Hardness (mg/L as CaCO3)"), values)


def _to_utm(frame: pd.DataFrame, step: dict) -> pd.DataFrame:
    """Latitude and longitude (WGS84) to UTM Easting and Northing in metres."""
    try:
        from pyproj import Transformer
    except ImportError as error:
        raise ValueError("pyproj is not installed. Run: pip install pyproj") from error

    lat_label = _column(frame, step.get("latitude", ""))
    lon_label = _column(frame, step.get("longitude", ""))
    zone = int(step.get("zone") or 0)

    if not 1 <= zone <= 60:
        raise ValueError("The UTM zone must be between 1 and 60.")

    base = 32700 if step.get("hemisphere") == "south" else 32600
    transformer = Transformer.from_crs("EPSG:4326", f"EPSG:{base + zone}", always_xy=True)

    lat = _numbers(frame, lat_label)
    lon = _numbers(frame, lon_label)
    valid = lat.notna() & lon.notna()

    easting = pd.Series(np.nan, index=frame.index)
    northing = pd.Series(np.nan, index=frame.index)
    xs, ys = transformer.transform(lon.loc[valid].to_numpy(), lat.loc[valid].to_numpy())
    easting.loc[valid] = xs
    northing.loc[valid] = ys

    result = _place(frame, str(step.get("easting_column") or "Easting (UTM)"), easting)
    return _place(result, str(step.get("northing_column") or "Northing (UTM)"), northing)


def _row_key(value) -> str:
    """A comparable text form of one cell, so a saved row can be matched to the same row later."""
    if value is None:
        return ""

    try:
        if pd.isna(value):
            return ""
    except (TypeError, ValueError):
        pass

    if isinstance(value, (int, float, np.number)) and not isinstance(value, bool):
        return f"{float(value):.9g}"

    if isinstance(value, pd.Timestamp) or (hasattr(value, "isoformat") and not isinstance(value, str)):
        return pd.Timestamp(value).isoformat()[:19].replace("T", " ")

    text = str(value).strip()

    if len(text) >= 19 and text[4:5] == "-" and text[10:11] in ("T", " "):
        return text[:19].replace("T", " ")

    return text


def _drop_rows(frame: pd.DataFrame, step: dict) -> pd.DataFrame:
    """
    Deletes the chosen rows from the view. Each row is matched by its position AND its values,
    so if earlier steps have changed the table, a row that no longer matches is kept, not deleted.
    """
    rows = step.get("rows") or []

    if not rows:
        raise ValueError("No rows were chosen.")

    if len(rows) > 5000:
        raise ValueError("Too many rows in one step (limit 5,000).")

    columns = len(frame.columns)
    to_drop = []

    for item in rows:
        try:
            label = int(item.get("id"))
        except (TypeError, ValueError):
            continue

        values = item.get("values") or []

        if label not in frame.index or len(values) != columns:
            continue

        current = [_row_key(value) for value in frame.loc[label].tolist()]
        wanted = [_row_key(value) for value in values]

        if current == wanted:
            to_drop.append(label)

    if not to_drop:
        raise ValueError("None of the chosen rows could be found. The table may have changed since they were selected.")

    return frame.drop(index=to_drop)


def apply_operation(frame: pd.DataFrame, step: dict) -> pd.DataFrame:
    """Runs one operation step. Raises ValueError with a plain-language reason."""
    op = step.get("op")

    if op == "calculate":
        return _calculate(frame, step)
    if op == "convert_units":
        return _convert(frame, step)
    if op == "running":
        return _running(frame, step)
    if op == "flag":
        return _flag(frame, step)
    if op == "charge_balance":
        return _charge_balance(frame, step)
    if op == "hardness":
        return _hardness(frame, step)
    if op == "to_utm":
        return _to_utm(frame, step)
    if op == "formula":
        result = evaluate_formula(frame, step.get("expression", ""))
        return _place(frame, _name(step, "Formula result"), result)

    if op == "drop_rows":
        return _drop_rows(frame, step)

    raise ValueError(f"Unknown operation: {op}")


# ---------------------------------------------------- selection statistics

def selection_statistics(rows: list) -> dict:
    """
    Statistics for the cells the user selected. The browser sends the selected values, Python
    calculates them, and nothing is stored.
    """
    frame = pd.DataFrame(rows).astype(object)

    if frame.empty:
        return {"cells": 0, "blank": 0, "numeric": 0, "text": 0, "by_column": []}

    blank = _blank_frame(frame)
    numbers = frame.apply(lambda column: pd.to_numeric(column, errors="coerce"))
    is_number = numbers.notna() & ~blank

    flat = numbers.where(is_number).to_numpy(dtype=float).ravel()
    flat = flat[~np.isnan(flat)]

    cells = int(frame.size)
    blank_count = int(blank.to_numpy().sum())
    numeric_count = int(is_number.to_numpy().sum())

    summary = {
        "cells": cells,
        "blank": blank_count,
        "numeric": numeric_count,
        "text": cells - blank_count - numeric_count,
    }

    if flat.size:
        series = pd.Series(flat)
        summary.update({
            "sum": _number(series.sum()),
            "mean": _number(series.mean()),
            "median": _number(series.median()),
            "min": _number(series.min()),
            "max": _number(series.max()),
            "std": _number(series.std()) if flat.size > 1 else None,
        })

    by_column = []

    for position in range(min(frame.shape[1], MAX_STAT_COLUMNS)):
        column_values = numbers.iloc[:, position][is_number.iloc[:, position]]
        entry = {
            "column": _column_letter(position),
            "cells": int(len(frame)),
            "blank": int(blank.iloc[:, position].sum()),
            "numeric": int(len(column_values)),
        }

        if len(column_values):
            entry.update({
                "sum": _number(column_values.sum()),
                "mean": _number(column_values.mean()),
                "min": _number(column_values.min()),
                "max": _number(column_values.max()),
            })

        by_column.append(entry)

    summary["by_column"] = by_column
    return summary