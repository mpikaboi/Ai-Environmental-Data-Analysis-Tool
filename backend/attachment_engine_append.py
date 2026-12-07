# APPEND the code below to the END of backend/data_engine.py.
# Nothing above it changes. io, json, os, pd and np are already imported at the top of that file.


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
