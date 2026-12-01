"""Reads a whole file and splits it into sections a person can pick from.

Every section is small enough to send to the AI on its own. The sections are saved
(see section_routes.py), so the same ones can be swapped in and out of any chat
without reading or uploading the big file again.

How each type is split:
  Word    at headings and "Appendix / Annex / Chapter / Section" lines; tables stay whole
  PDF     groups of pages
  Excel   each sheet, in blocks of rows (header repeated)
  CSV     blocks of rows (header repeated)
  other   text, JSON, XML, KML: blocks of paragraphs
"""

import io
import json
import os
import re
from pathlib import Path

import pandas as pd
from defusedxml import ElementTree as SafeElementTree
from pypdf import PdfReader
from xml.etree import ElementTree as StdElementTree

import docx_reader

SECTION_MAX_CHARS = int(os.getenv("SECTION_MAX_CHARS", "8000"))
MAX_SECTIONS = int(os.getenv("MAX_SECTIONS", "400"))

SECTION_START = re.compile(r"^(appendix|annex|chapter|section|part)\s+[\w.\-]+", re.IGNORECASE)

# A line that ends in a page number is a table-of-contents entry, not a real heading.
ENDS_WITH_PAGE_NUMBER = re.compile(r"\s\d{1,4}\s*$")

# A section shorter than this is only a stub (for example a heading with nothing under it).
MIN_SECTION_CHARS = int(os.getenv("MIN_SECTION_CHARS", "300"))


# ----------------------------------------------------------------- helpers

def _one_line(text: str, length: int) -> str:
    return " ".join(text.split())[:length]


def _cut(text: str, limit: int = SECTION_MAX_CHARS) -> list:
    """Cuts text into pieces of at most `limit` characters, at line breaks where possible."""
    pieces = []

    while len(text) > limit:
        at = text.rfind("\n", 0, limit)
        at = at if at > limit // 2 else limit
        pieces.append(text[:at].rstrip())
        text = text[at:].lstrip("\n")

    if text.strip():
        pieces.append(text)

    return pieces


def _pack(units: list, title_for, kind: str) -> list:
    """Packs (label, text) units, in order, into sections of at most SECTION_MAX_CHARS."""
    sections = []
    group = []
    size = 0

    def flush():
        nonlocal group, size

        if group:
            sections.append({
                "title": title_for([label for label, _ in group]),
                "kind": kind,
                "text": "\n\n".join(text for _, text in group),
            })

        group = []
        size = 0

    for label, text in units:
        for piece in _cut(text):
            if size + len(piece) > SECTION_MAX_CHARS:
                flush()

            group.append((label, piece))
            size += len(piece) + 2

    flush()
    return sections


# -------------------------------------------------------------------- Word

def _split_docx(content: bytes) -> list:
    sections = []
    current = []
    size = 0
    images = 0
    base = ""
    part = 1
    kinds = set()

    def flush():
        nonlocal current, size, images

        if not current:
            return

        title = base or _one_line(current[0], 60) or "Document"
        words = sum(len(piece) for piece in current if piece != docx_reader.IMAGE_MARK)

        if images and words < MIN_SECTION_CHARS:
            kind = "images"
        else:
            kind = "tables" if kinds == {"table"} else "mixed" if "table" in kinds else "text"

        sections.append({
            "title": f"{title} (part {part})" if part > 1 else title,
            "kind": kind,
            "text": "\n\n".join(current),
        })

        current, size, images = [], 0, 0
        kinds.clear()

    for block in docx_reader.blocks_of(content):
        starts = block["kind"] == "text" and not block.get("image") and (
            block.get("heading")
            or (
                len(block["text"]) < 100
                and SECTION_START.match(block["text"])
                and not ENDS_WITH_PAGE_NUMBER.search(block["text"])
            )
        )

        if starts:
            flush()
            base, part = _one_line(block["text"], 120), 1

        for piece in _cut(docx_reader.render_block(block)):
            if size + len(piece) > SECTION_MAX_CHARS and current:
                flush()
                part += 1

            current.append(piece)
            kinds.add(block["kind"])
            images += 1 if block.get("image") else 0
            size += len(piece) + 2

    flush()
    return _merge_stubs(sections)


def _merge_stubs(sections: list) -> list:
    """
    A heading with almost nothing under it (a stub) is joined to the section after it,
    so it never stands alone as an empty choice. Image-only sections stay separate,
    because they are real sections whose content is a picture.
    """
    merged = []
    carry = ""

    for section in sections:
        is_stub = len(section["text"]) < MIN_SECTION_CHARS and section["kind"] != "images"

        if carry:
            joined = carry + "\n\n" + section["text"]

            if len(joined) <= SECTION_MAX_CHARS * 1.1:
                section = {**section, "text": joined}
            else:
                merged.append({"title": _one_line(carry, 60), "kind": "text", "text": carry})

            carry = ""

        if is_stub and len(section["text"]) < MIN_SECTION_CHARS:
            carry = section["text"]
        else:
            merged.append(section)

    if carry:
        if merged and len(merged[-1]["text"]) + len(carry) <= SECTION_MAX_CHARS * 1.1:
            merged[-1] = {**merged[-1], "text": merged[-1]["text"] + "\n\n" + carry}
        else:
            merged.append({"title": _one_line(carry, 60), "kind": "text", "text": carry})

    return merged


# --------------------------------------------------------------------- PDF

def _split_pdf(content: bytes) -> list:
    reader = PdfReader(io.BytesIO(content))
    units = [(index + 1, f"[Page {index + 1}]\n{page.extract_text() or ''}") for index, page in enumerate(reader.pages)]

    def title(pages):
        return f"Page {pages[0]}" if pages[0] == pages[-1] else f"Pages {pages[0]} to {pages[-1]}"

    return _pack([unit for unit in units if unit[1].split("\n", 1)[1].strip()], title, "text")


# ------------------------------------------------------------ tables (Excel/CSV)

def _cell(value) -> str:
    """One spreadsheet cell as text. Never fails, whatever the cell holds."""
    try:
        return "" if pd.isna(value) else str(value)
    except (TypeError, ValueError):
        return str(value)


def _split_frame(frame: pd.DataFrame, name: str) -> list:
    header = " | ".join(str(column) for column in frame.columns)
    sections = []
    rows = []
    first = 1
    size = len(header)

    def flush(last: int):
        nonlocal rows, size

        if rows:
            sections.append({
                "title": f"{name}, rows {first} to {last}" if name else f"Rows {first} to {last}",
                "kind": "table",
                "text": header + "\n" + "\n".join(rows),
            })

        rows, size = [], len(header)

    for number, record in enumerate(frame.itertuples(index=False), start=1):
        line = " | ".join(_cell(value) for value in record)

        if size + len(line) > SECTION_MAX_CHARS and rows:
            flush(number - 1)
            first = number

        rows.append(line)
        size += len(line) + 1

    flush(len(frame))
    return sections


def _split_excel(content: bytes) -> list:
    sections = []

    for sheet, frame in pd.read_excel(io.BytesIO(content), sheet_name=None).items():
        sections.extend(_split_frame(frame, str(sheet)))

    return sections


def _split_csv(content: bytes) -> list:
    try:
        frame = pd.read_csv(io.BytesIO(content))
    except UnicodeDecodeError:
        frame = pd.read_csv(io.BytesIO(content), encoding="latin-1")

    return _split_frame(frame, "")


# ------------------------------------------------------- plain text and others

def _decode(content: bytes) -> str:
    try:
        return content.decode("utf-8")
    except UnicodeDecodeError:
        return content.decode("latin-1")


def _split_text(text: str, numbered: bool = False) -> list:
    """Blocks of paragraphs. With numbered=True (JSON, XML, KML) titles are "Part 1", "Part 2"..."""
    paragraphs = [item for item in re.split(r"\n\s*\n", text) if item.strip()]
    count = 0

    def title(labels):
        nonlocal count
        count += 1
        return f"Part {count}" if numbered else (_one_line(labels[0], 60) or "Text")

    return _pack([(paragraph, paragraph) for paragraph in paragraphs], title, "text")


# ------------------------------------------------------------------ public

def split_file(content: bytes, filename: str) -> tuple:
    """Returns (sections, note). Each section has title, kind, preview, text, char_count, position."""
    extension = Path(filename).suffix.lower()

    if extension == ".docx":
        sections = _split_docx(content)
    elif extension == ".pdf":
        sections = _split_pdf(content)
    elif extension in {".xlsx", ".xls"}:
        sections = _split_excel(content)
    elif extension == ".csv":
        sections = _split_csv(content)
    elif extension == ".txt":
        sections = _split_text(_decode(content))
    elif extension == ".json":
        sections = _split_text(json.dumps(json.loads(_decode(content)), indent=2), numbered=True)
    elif extension == ".xml":
        root = SafeElementTree.fromstring(content)
        sections = _split_text(StdElementTree.tostring(root, encoding="unicode"), numbered=True)
    elif extension in {".kml", ".kmz"}:
        import kml_engine  # only needed for KML, so it is loaded here

        sections = _split_text(kml_engine.summarize_for_ai(content, filename), numbered=True)
    elif extension == ".doc":
        raise ValueError("Please convert legacy .doc files to .docx.")
    else:
        raise ValueError(f"Sections are not available for {extension or 'this'} files.")

    if not sections:
        raise ValueError("No readable text was found in this file. Scanned pages and images are not read.")

    note = None

    if len(sections) > MAX_SECTIONS:
        note = (
            f"This file has {len(sections)} sections. Only the first {MAX_SECTIONS} were saved. "
            "Split the file into smaller files to use the rest."
        )
        sections = sections[:MAX_SECTIONS]

    for position, section in enumerate(sections, start=1):
        section["position"] = position
        section["preview"] = _one_line(section["text"], 160)
        section["char_count"] = len(section["text"])

    return sections, note
