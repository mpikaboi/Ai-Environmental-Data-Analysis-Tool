"""
Adds a saved 'drop_rows' step to the Data Explorer: rows are matched by their position and
their values, so a deletion can never remove the wrong row. Also returns the row positions
with each page. Run once from the backend folder:  python apply_delete_rows_backend.py
"""

from pathlib import Path
import sys

folder = Path(__file__).resolve().parent
engine = folder / "data_engine.py"
operations = folder / "data_operations.py"

for needed in (engine, operations):
    if not needed.exists():
        sys.exit(f"{needed.name} was not found in the backend folder.")

engine_text = engine.read_text(encoding="utf-8")
operations_text = operations.read_text(encoding="utf-8")

if "_drop_rows" in operations_text:
    sys.exit("This change is already applied. Nothing was written.")


def replace_once(source: str, old: str, new: str, label: str) -> str:
    count = source.count(old)

    if count != 1:
        sys.exit(f"{label}: found {count} times (needs 1). Nothing was written. Send the file to the assistant.")

    return source.replace(old, new)


# data_engine.py: the step is allowed, and each page returns its rows' positions.
engine_text = replace_once(
    engine_text,
    '    "calculate", "convert_units", "running", "flag", "charge_balance", "hardness", "to_utm",\n}\n',
    '    "calculate", "convert_units", "running", "flag", "charge_balance", "hardness", "to_utm", "drop_rows",\n}\n',
    "transform list",
)

engine_text = replace_once(
    engine_text,
    '        "rows": json.loads(window.to_json(orient="values", date_format="iso", default_handler=str)),\n'
    '        "first_row_number": start + 1,\n',
    '        "rows": json.loads(window.to_json(orient="values", date_format="iso", default_handler=str)),\n'
    '        "row_ids": [int(label) for label in window.index],\n'
    '        "first_row_number": start + 1,\n',
    "page rows",
)

# data_operations.py: the step itself.
operations_text = replace_once(
    operations_text,
    '"to_utm", "formula"}',
    '"to_utm", "formula", "drop_rows"}',
    "operation list",
)

operations_text = replace_once(
    operations_text,
    '    raise ValueError(f"Unknown operation: {op}")\n',
    '    if op == "drop_rows":\n'
    '        return _drop_rows(frame, step)\n'
    '\n'
    '    raise ValueError(f"Unknown operation: {op}")\n',
    "operation dispatch",
)

operations_text = replace_once(
    operations_text,
    "def apply_operation(frame: pd.DataFrame, step: dict) -> pd.DataFrame:\n",
    '''def _row_key(value) -> str:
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
''',
    "helper functions",
)

engine.write_text(engine_text, encoding="utf-8")
operations.write_text(operations_text, encoding="utf-8")
print("Backend updated: rows can be deleted as a saved step. Restart the backend.")