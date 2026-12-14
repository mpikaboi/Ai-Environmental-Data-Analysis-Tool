# In backend/data_routes.py, DELETE the borehole block added earlier (from the line
# "# ------------------------------------------------------------ borehole row" to the end of the file),
# then PASTE the code below at the end of the file.
# json, HTTPException, Depends and get_current_user are already imported at the top of data_routes.py.


# ------------------------------------------------------------ borehole rows

def _hash_column(frame):
    """The column whose heading is exactly '#'. Its values are the borehole numbers."""
    for column in frame.columns:
        if str(column).strip() == "#":
            return column

    raise HTTPException(status_code=422, detail='This sheet has no column headed "#".')


@router.get("/boreholes/{file_id}")
def borehole_numbers(file_id: str, sheet: str = "", user=Depends(get_current_user)):
    """The numbers in the # column, for the Select borehole list."""
    tables, _ = _tables(file_id, user.id)
    frame, name, _ = _cleaned_table(tables, sheet, file_id)
    column = _hash_column(frame)

    numbers = sorted({int(value) for value in frame[column].dropna() if float(value).is_integer()})
    return {"sheet": name, "numbers": numbers}


@router.get("/borehole/{file_id}")
def borehole_row(
    file_id: str,
    sheet: str = "",
    number: int = 0,
    collar: str = "",
    water: str = "",
    user=Depends(get_current_user),
):
    """
    The row whose # value is number, with all its values. When collar and water are given,
    Python also calculates that row's groundwater elevation: collar elevation minus water level.
    """
    tables, _ = _tables(file_id, user.id)
    frame, name, _ = _cleaned_table(tables, sheet, file_id)
    column = _hash_column(frame)

    matches = frame[frame[column] == number]

    if matches.empty:
        raise HTTPException(status_code=404, detail=f"No row has # {number}.")

    values = json.loads(matches.iloc[[0]].to_json(orient="records", date_format="iso", default_handler=str))[0]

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
