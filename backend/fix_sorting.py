"""
Makes sorting in the Data Explorer safe for columns that mix numbers and text.
Run once from the backend folder:  python fix_sorting.py
The file is only written if the expected code is found exactly once.
"""

from pathlib import Path
import sys

path = Path(__file__).resolve().parent / "data_engine.py"

if not path.exists():
    sys.exit(f"data_engine.py was not found in {path.parent}. Save this script in the backend folder.")

text = path.read_text(encoding="utf-8")

old = (
    '    if sort and sort in {str(column) for column in result.columns}:\n'
    '        label = _column(result, sort)\n'
    '        result = result.sort_values(label, ascending=not descending, na_position="last", kind="stable")\n'
)

new = (
    '    if sort and sort in {str(column) for column in result.columns}:\n'
    '        label = _column(result, sort)\n'
    '\n'
    '        def sort_key(value):\n'
    '            # Numbers first (numeric text counts as a number), then text. Blanks go last.\n'
    '            # Sorting this way means a column that mixes numbers and text cannot raise an error.\n'
    '            if value is None or (isinstance(value, str) and value.strip() == ""):\n'
    '                return (2, 0.0, "")\n'
    '            if not isinstance(value, str) and pd.isna(value):\n'
    '                return (2, 0.0, "")\n'
    '            try:\n'
    '                return (0, float(value), "")\n'
    '            except (TypeError, ValueError):\n'
    '                return (1, 0.0, str(value).lower())\n'
    '\n'
    '        keys = [sort_key(value) for value in result[label].tolist()]\n'
    '        filled = sorted((i for i, key in enumerate(keys) if key[0] != 2), key=lambda i: keys[i])\n'
    '        blank = [i for i, key in enumerate(keys) if key[0] == 2]\n'
    '\n'
    '        if descending:\n'
    '            filled.reverse()\n'
    '\n'
    '        result = result.iloc[filled + blank]\n'
)

count = text.count(old)

if count != 1:
    sys.exit(f"Expected the sorting code once, found {count}. Nothing was changed. Send data_engine.py to the assistant.")

path.write_text(text.replace(old, new), encoding="utf-8")
print("data_engine.py updated: mixed columns now sort safely.")