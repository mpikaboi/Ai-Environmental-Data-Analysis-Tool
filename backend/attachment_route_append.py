# APPEND the code below to the END of backend/data_routes.py.
# Nothing above it changes. Depends, HTTPException, Field, BaseModel and get_current_user are already imported.


# ------------------------------------------------------------ chat attachments

class DistanceSettings(BaseModel):
    id_column: str
    x_column: str
    y_column: str
    kind: str = "latlon"


class AttachmentRequest(BaseModel):
    file_id: str
    sheet: str = ""
    q: str = ""
    sort: str = ""
    desc: bool = False
    filters: list = Field(default_factory=list)
    distances: DistanceSettings | None = None


@router.post("/attachment")
def chat_attachment(body: AttachmentRequest, user=Depends(get_current_user)):
    """
    What the Data Explorer is showing, ready to attach to the chat: the viewed rows (after
    filters, search and sort) and, if requested, the borehole distance tables. Each part is
    limited to fit the AI's context, and says how many rows it includes.
    """
    tables, _ = _tables(body.file_id, user.id)
    frame, name, _ = _cleaned_table(tables, body.sheet, body.file_id)

    planned = 1 + (1 if body.distances else 0)
    max_chars = data_engine.ATTACHMENT_MAX_CHARS // planned

    try:
        viewed = data_engine.view_rows(frame, body.q, body.sort, body.desc, body.filters)
        parts = [
            data_engine.table_attachment(
                viewed,
                f'Viewed table "{name}" (filters: {len(body.filters)}, search: "{body.q}" )',
                max_chars,
            )
        ]

        if body.distances:
            result = data_engine.borehole_distances(
                frame, body.distances.id_column, body.distances.x_column, body.distances.y_column, body.distances.kind
            )
            parts.append(
                data_engine.distance_attachment(
                    result,
                    f'Borehole distances in metres, from "{name}" (nearest first)',
                    max_chars,
                )
            )
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error))

    return {"sheet": name, "parts": parts}
