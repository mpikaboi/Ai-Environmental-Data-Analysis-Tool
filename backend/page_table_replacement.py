# Replace the existing page_table function in backend/data_engine.py with the code below,
# and add the column_letter helper directly above it.


def column_letter(position: int) -> str:
    """Excel column letter for a zero-based position: 0 -> A, 25 -> Z, 26 -> AA."""
    letters = ""
    number = position + 1

    while number:
        number, remainder = divmod(number - 1, 26)
        letters = chr(65 + remainder) + letters

    return letters


def _headings(frame: pd.DataFrame) -> list:
    """Each heading as Python reads it: its Excel column letter, its type and how many cells hold a value."""
    return [
        {
            "letter": column_letter(position),
            "name": str(column),
            "type": "number" if pd.api.types.is_numeric_dtype(frame[column]) else
                    "date" if pd.api.types.is_datetime64_any_dtype(frame[column]) else "text",
            "filled": int(frame[column].notna().sum()),
        }
        for position, column in enumerate(frame.columns)
    ]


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
        "headings": _headings(result),
        "rows": json.loads(window.to_json(orient="values", date_format="iso", default_handler=str)),
        "first_row_number": start + 1,
        "page": page,
        "pages": pages,
        "page_size": page_size,
        "total_rows": total,
        "all_rows": int(len(frame)),
    }
