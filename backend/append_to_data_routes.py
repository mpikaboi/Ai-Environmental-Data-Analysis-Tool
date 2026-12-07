# APPEND the code below to the END of backend/data_routes.py (after the last existing route).
# Nothing else in data_routes.py changes. json, HTTPException, Depends and get_current_user
# are already imported at the top of that file.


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
