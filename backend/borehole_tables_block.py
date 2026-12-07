# In backend/data_engine.py, DELETE the whole existing function
#     def borehole_distances(...):
# (everything from that line down to, but not including, the line
#  "# -------------------------------------------------------------------- paging")
# then PASTE the code below in its place. _haversine_m above it stays unchanged.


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
