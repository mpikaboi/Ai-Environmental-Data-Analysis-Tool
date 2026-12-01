"""Read a stored file into sections, list them, and load chosen sections for the AI.

The big file is read once (POST). After that, chats only refer to section ids, so the
file is never uploaded again and sections can be swapped in and out freely.
"""

from __future__ import annotations

import os
import re

from fastapi import APIRouter, Depends, HTTPException

try:
    from .auth import get_current_user
    from .supabase_client import get_supabase_admin
    from . import sectioner
except ImportError:
    from auth import get_current_user
    from supabase_client import get_supabase_admin
    import sectioner

router = APIRouter(tags=["File sections"])

BUCKET = "datasets"

# Most section text that may go into one question. Keep it below the model's context window.
SECTION_CHAR_LIMIT = int(os.getenv("SECTION_CHAR_LIMIT", "45000"))

# A file whose text is this short is not split: it is small enough to analyse as a whole.
SMALL_FILE_CHARS = int(os.getenv("SMALL_FILE_CHARS", "40000"))

UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.IGNORECASE)
LIST_COLUMNS = "id,position,title,kind,preview,char_count"


def _owned_file(file_id: str, user_id: str) -> dict:
    if not UUID.match(file_id):
        raise HTTPException(status_code=400, detail="Invalid file id.")

    rows = (
        get_supabase_admin()
        .table("files")
        .select("id,name,storage_path")
        .eq("id", file_id)
        .eq("user_id", user_id)
        .limit(1)
        .execute()
        .data
    )

    if not rows:
        raise HTTPException(status_code=404, detail="File not found.")

    return rows[0]


def _listing(file_id: str, user_id: str, note: str | None = None) -> dict:
    rows = (
        get_supabase_admin()
        .table("file_sections")
        .select(LIST_COLUMNS)
        .eq("file_id", file_id)
        .eq("user_id", user_id)
        .order("position")
        .execute()
        .data
    )

    return {
        "file_id": file_id,
        "large": bool(rows),
        "total_chars": sum(row["char_count"] for row in rows),
        "whole_text": None,
        "sections": rows,
        "char_limit": SECTION_CHAR_LIMIT,
        "note": note,
    }


@router.get("/files/{file_id}/sections")
def list_sections(file_id: str, user=Depends(get_current_user)):
    """The saved sections of a file (no text, just titles, sizes and previews)."""
    _owned_file(file_id, user.id)
    return _listing(file_id, user.id)


@router.post("/files/{file_id}/sections")
def read_file_into_sections(file_id: str, rebuild: bool = False, user=Depends(get_current_user)):
    """
    Reads the whole stored file. A large file is saved as sections; a small one is not split,
    and its whole text is returned instead (large=false).

    If sections already exist they are returned as they are. With rebuild=true the file is
    read again and the old sections are replaced, which also clears them from any chat.
    """
    file = _owned_file(file_id, user.id)
    supabase = get_supabase_admin()

    existing = supabase.table("file_sections").select("id").eq("file_id", file_id).limit(1).execute().data

    if existing and not rebuild:
        return _listing(file_id, user.id)

    try:
        content = supabase.storage.from_(BUCKET).download(file["storage_path"])
    except Exception:
        raise HTTPException(status_code=502, detail="Could not read the file from storage.")

    try:
        sections, note = sectioner.split_file(content, file["name"])
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error))
    except Exception as error:
        import traceback

        traceback.print_exc()
        raise HTTPException(
            status_code=422,
            detail=f"This file could not be read ({type(error).__name__}: {error}).",
        )

    total = sum(section["char_count"] for section in sections)

    if total <= SMALL_FILE_CHARS:
        # Small enough to analyse whole, so nothing is saved and no choice is needed.
        if existing:
            supabase.table("file_sections").delete().eq("file_id", file_id).execute()

        return {
            "file_id": file_id,
            "large": False,
            "total_chars": total,
            "whole_text": "\n\n".join(section["text"] for section in sections),
            "sections": [],
            "char_limit": SECTION_CHAR_LIMIT,
            "note": None,
        }

    if existing:
        supabase.table("file_sections").delete().eq("file_id", file_id).execute()

    rows = [
        {
            "user_id": user.id,
            "file_id": file_id,
            "position": section["position"],
            "title": section["title"],
            "kind": section["kind"],
            "preview": section["preview"],
            "text": section["text"],
            "char_count": section["char_count"],
        }
        for section in sections
    ]

    for start in range(0, len(rows), 50):
        supabase.table("file_sections").insert(rows[start:start + 50]).execute()

    return _listing(file_id, user.id, note)


@router.get("/sections/{section_id}")
def read_section(section_id: str, user=Depends(get_current_user)):
    """The full text of one section, for previewing before it is used."""
    if not UUID.match(section_id):
        raise HTTPException(status_code=400, detail="Invalid section id.")

    rows = (
        get_supabase_admin()
        .table("file_sections")
        .select("id,title,kind,text,char_count")
        .eq("id", section_id)
        .eq("user_id", user.id)
        .limit(1)
        .execute()
        .data
    )

    if not rows:
        raise HTTPException(status_code=404, detail="Section not found.")

    return rows[0]


def load_sections_for_ai(user_id: str, section_ids: list) -> list:
    """
    Turns chosen sections into the same kind of entry the AI prompt already uses for files:
    one entry per file, with the chosen sections in file order.
    """
    ids = list(dict.fromkeys(section_ids))

    rows = (
        get_supabase_admin()
        .table("file_sections")
        .select("id,file_id,position,title,text,char_count,files(name,file_type)")
        .in_("id", ids)
        .eq("user_id", user_id)
        .execute()
        .data
    )

    if len(rows) != len(ids):
        raise HTTPException(
            status_code=400,
            detail="Some chosen sections no longer exist. Open the section picker and choose them again.",
        )

    total = sum(row["char_count"] for row in rows)

    if total > SECTION_CHAR_LIMIT:
        raise HTTPException(
            status_code=413,
            detail=(
                f"The chosen sections total {total:,} characters but the limit is "
                f"{SECTION_CHAR_LIMIT:,}. Remove some sections and try again."
            ),
        )

    by_file: dict = {}

    for row in sorted(rows, key=lambda item: (item["file_id"], item["position"])):
        by_file.setdefault(row["file_id"], []).append(row)

    return [
        {
            "filename": group[0]["files"]["name"],
            "type": group[0]["files"]["file_type"],
            "sections_included": [row["title"] for row in group],
            "extracted_text": "\n\n".join(f"## {row['title']}\n{row['text']}" for row in group),
            "note": (
                "Only the chosen sections of this file were provided. "
                "Do not claim to have read any other part of it."
            ),
        }
        for group in by_file.values()
    ]
