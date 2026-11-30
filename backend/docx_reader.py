"""Reads a Word document for the AI: paragraphs AND tables, in document order.

A large document cannot be sent to the model whole. When it does not fit the budget, the
parts that match the user's question are chosen (for example "Table 7" or a keyword), and
the result says exactly what was and was not included, so the AI never claims to have
read more than it was given.
"""

import io
import re

from docx import Document
from docx.table import Table
from docx.text.paragraph import Paragraph

OUTLINE_MAX_TABLES = 150
IMAGE_MARK = "[Image, not read]"

STOP_WORDS = {
    "the", "and", "for", "with", "what", "from", "this", "that", "about", "all", "can",
    "you", "please", "show", "give", "tell", "are", "how", "many", "does", "into",
    "table", "tables", "data", "analyse", "analyze", "summarise", "summarize",
}


def _clean(text: str) -> str:
    return " ".join(text.split())


def _table_rows(table: Table) -> list:
    rows = []

    for row in table.rows:
        cells = []
        previous = None

        for cell in row.cells:
            # A merged cell appears once per column it spans: keep it once.
            if previous is not None and cell._tc is previous:
                continue

            previous = cell._tc
            cells.append(_clean(cell.text))

        if any(cells):
            rows.append(" | ".join(cells))

    return rows


def _blocks(document) -> list:
    """Paragraphs and tables in the order they appear in the document."""
    blocks = []
    caption = ""
    table_number = 0

    for child in document.element.body.iterchildren():
        tag = child.tag.rsplit("}", 1)[-1]

        if tag == "p":
            paragraph = Paragraph(child, document)
            text = _clean(paragraph.text)

            if text:
                style = (paragraph.style.name or "").lower()
                blocks.append({
                    "kind": "text",
                    "caption": "",
                    "text": text,
                    "heading": style.startswith(("heading", "title")),
                })
                caption = text

            # A picture or drawing: its content cannot be read, but its place in the document is kept.
            if child.xpath(".//w:drawing | .//w:pict"):
                blocks.append({"kind": "text", "caption": "", "text": IMAGE_MARK, "heading": False, "image": True})

        elif tag == "tbl":
            rows = _table_rows(Table(child, document))

            if rows:
                table_number += 1
                blocks.append({
                    "kind": "table",
                    "number": table_number,
                    "caption": caption[:120],
                    "rows": len(rows),
                    "text": "\n".join(rows),
                })

    return blocks


def _render(block: dict, limit: int = 0) -> str:
    if block["kind"] == "text":
        return block["text"]

    body = block["text"]
    note = ""

    if limit and len(body) > limit:
        body = body[:limit].rsplit("\n", 1)[0]
        note = "\n[table continues, shortened to fit]"

    heading = f"[Table {block['number']}] {block['caption']}".strip()

    return f"{heading}\n{body}{note}"


def _terms(question: str) -> list:
    words = re.findall(r"[a-z0-9]{3,}", question.lower())
    return [word for word in dict.fromkeys(words) if word not in STOP_WORDS]


def _score(block: dict, terms: list, wanted_numbers: set) -> int:
    score = 0

    if block["kind"] == "table" and block["number"] in wanted_numbers:
        score += 100

    caption = block["caption"].lower()
    body = block["text"][:3000].lower()

    for term in terms:
        if term in caption:
            score += 3
        if term in body:
            score += 1

    return score


def read_docx(content: bytes, filename: str, question: str, budget: int) -> dict:
    document = Document(io.BytesIO(content))
    blocks = _blocks(document)

    tables = [block for block in blocks if block["kind"] == "table"]
    full_size = sum(len(_render(block)) + 2 for block in blocks)

    terms = _terms(question)
    wanted_numbers = {int(number) for number in re.findall(r"table\s*#?\s*(\d+)", question.lower())}

    if full_size <= budget:
        chosen = list(range(len(blocks)))
    else:
        ranked = sorted(
            range(len(blocks)),
            key=lambda index: (-_score(blocks[index], terms, wanted_numbers), index),
        )

        chosen = []
        used = 0

        for index in ranked:
            size = len(_render(blocks[index])) + 2

            if used + size > budget:
                # A table that is too big on its own is still included, cut at a row.
                room = budget - used

                if blocks[index]["kind"] == "table" and room > 500:
                    blocks[index] = {**blocks[index], "text": blocks[index]["text"][:room].rsplit("\n", 1)[0]}
                    chosen.append(index)
                    used = budget

                continue

            chosen.append(index)
            used += size

        chosen.sort()

    parts = [_render(blocks[index]) for index in chosen]
    included_tables = sum(1 for index in chosen if blocks[index]["kind"] == "table")
    complete = len(chosen) == len(blocks) and full_size <= budget

    result = {
        "filename": filename,
        "type": ".docx",
        "paragraphs": sum(1 for block in blocks if block["kind"] == "text"),
        "tables": len(tables),
        "images_not_read": len(document.inline_shapes),
        "extracted_text": "\n\n".join(parts),
        "coverage": {
            "complete": complete,
            "tables_included": included_tables,
            "tables_total": len(tables),
            "characters_in_document": full_size,
            "characters_sent": sum(len(part) + 2 for part in parts),
        },
    }

    if not complete:
        result["coverage"]["note"] = (
            "This document is larger than can be read at once, so the parts that best match the "
            "question were selected. Do NOT claim to have read the rest. Tell the user which tables "
            "were missing and that they can ask about a specific table, for example 'Table 12'."
        )

        result["table_index"] = [
            f"Table {block['number']}: {block['caption'] or 'no caption'} ({block['rows']} rows)"
            for block in tables[:OUTLINE_MAX_TABLES]
        ]

    if result["images_not_read"]:
        result["image_note"] = (
            f"The document contains {result['images_not_read']} images. Images and scanned pages "
            "are not read, only text and tables."
        )

    return result


def blocks_of(content: bytes) -> list:
    """All paragraphs and tables of a document, in order (used by sectioner.py)."""
    return _blocks(Document(io.BytesIO(content)))


def render_block(block: dict) -> str:
    return _render(block)
