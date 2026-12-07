# In backend/data_routes.py, DELETE any borehole block added earlier (from the line
# "# ------------------------------------------------------------ borehole rows" to the end of the file),
# then PASTE the code below at the end of the file.
# json, HTTPException, Depends and get_current_user are already imported at the top of data_routes.py.


# ------------------------------------------------------------ borehole rows

def _find_column(frame, name: str):
    """The sheet's own column label whose heading matches name (ignoring surrounding spaces)."""
    wanted = str(name).strip()

    for label in frame.columns:
        if str(label).strip() == wanted:
            return label

    raise HTTPException(status_code=404, detail=f'The column "{wanted}" is not in this sheet.')


def _shown(value) -> str:
    """A cell as the user sees it: whole numbers without a decimal point (1, not 1.0)."""
    if isinstance(value, float) and value.is_integer():
        return str(int(value))

    return str(value).strip()


def _rows_with(frame, label, value: str):
    """Rows where the column holds value. Numeric columns match by number, text columns by text."""
    series = frame[label]
    wanted = str(value).strip()

    if series.dtype.kind in "iuf":
        try:
            return series == float(wanted)
        except ValueError:
            return series.notna() & False

    return series.astype(str).str.strip() == wanted


@router.get("/column-values/{file_id}")
def column_values(file_id: str, sheet: str = "", column: str = "", user=Depends(get_current_user)):
    """The distinct values of one column, in the order they appear, for the value list."""
    tables, _ = _tables(file_id, user.id)
    frame, name, _ = _cleaned_table(tables, sheet, file_id)
    label = _find_column(frame, column)

    values = list(dict.fromkeys(_shown(value) for value in frame[label].dropna() if _shown(value)))

    return {"sheet": name, "column": str(label), "values": values[:2000], "total": len(values)}


@router.get("/borehole/{file_id}")
def borehole_row(
    file_id: str,
    sheet: str = "",
    column: str = "",
    value: str = "",
    collar: str = "",
    water: str = "",
    user=Depends(get_current_user),
):
    """
    The whole row where the chosen column holds the chosen value (the borehole ID).
    When collar and water are given, Python also calculates that row's groundwater
    elevation: collar elevation minus water level.
    """
    tables, _ = _tables(file_id, user.id)
    frame, name, _ = _cleaned_table(tables, sheet, file_id)
    label = _find_column(frame, column)

    matches = frame[_rows_with(frame, label, value)]

    if matches.empty:
        raise HTTPException(status_code=404, detail=f'No row has "{value}" in "{column}".')

    values = json.loads(matches.iloc[[0]].to_json(orient="records", date_format="iso", default_handler=str))[0]

    result = {
        "sheet": name,
        "column": str(label),
        "value": value,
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
