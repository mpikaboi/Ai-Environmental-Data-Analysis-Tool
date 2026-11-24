"""
Report export: turns a saved report version into a PDF, Word or Excel file.

The Reports section stores each version as structured content (sections made of
paragraphs, bullet lists, tables, AI narrative and validation checks). The
functions here only lay that content out, they never change a figure or call
the AI. PDF uses ReportLab, Word uses python-docx and Excel uses openpyxl.
"""

import html
import io
import re
from datetime import datetime

ORIGIN_LABELS = {
    "calculated": "Calculated",
    "ai": "AI interpretation",
    "recorded": "Recorded",
}

CHECK_LABELS = {"pass": "Pass", "warn": "Check", "info": "Note"}

DISCLAIMER = (
    "Calculated figures come from the uploaded files. AI-written text has not been "
    "verified. Review both against your original geological records before relying on them."
)

TEAL = "0B7468"
TEAL_SOFT = "E3F3F1"
ROW_ALT = "F4F8FA"
GRID = "CFD8DC"
MUTED = "5C6780"

_CONTROL_CHARS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")


# ------------------------------------------------------------------ helpers


def clean_text(value) -> str:
    """Text that every output format accepts (no control characters)."""
    if value is None:
        return ""
    return _CONTROL_CHARS.sub("", str(value))


def pdf_text(value) -> str:
    """Text for the PDF's built-in Helvetica font, which only covers Latin-1/Windows-1252."""
    text = clean_text(value)
    replacements = {
        "\u2265": ">=",
        "\u2264": "<=",
        "\u2192": "->",
        "\u2190": "<-",
        "\u2248": "~",
        "\u2212": "-",
        "\u2713": "OK",
        "\u2714": "OK",
        "\u2011": "-",
        "\u00a0": " ",
        "\u2009": " ",
        "\u202f": " ",
    }
    for old, new in replacements.items():
        text = text.replace(old, new)
    return text.encode("cp1252", errors="replace").decode("cp1252")


def format_date(value) -> str:
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return f"{parsed.day} {parsed.strftime('%b %Y')}"
    except (ValueError, TypeError):
        return clean_text(value)


def safe_filename(title: str, version_number: int, extension: str) -> str:
    base = re.sub(r"[^A-Za-z0-9._-]+", "_", clean_text(title)).strip("._") or "report"
    return f"{base[:80]}_v{version_number}.{extension}"


def report_meta_line(content: dict, version_number: int) -> str:
    parts = [
        clean_text(content.get("template_label", "")),
        f"Version {version_number}",
        f"generated {format_date(content.get('generated_at', ''))}",
    ]

    if content.get("project"):
        parts.append(clean_text(content["project"]))

    narrative = content.get("narrative") or {}

    if narrative.get("model"):
        parts.append(f"AI narrative by {clean_text(narrative['model'])}")

    return " · ".join(part for part in parts if part)


def sections_of(content: dict) -> list:
    sections = content.get("sections")
    return sections if isinstance(sections, list) else []


def blocks_of(section: dict) -> list:
    blocks = section.get("blocks")
    return blocks if isinstance(blocks, list) else []


def origin_label(block: dict) -> str:
    return ORIGIN_LABELS.get(block.get("origin") or "", "")


# ------------------------------------------------- tiny markdown (AI narrative)


def parse_markdown(text: str) -> list:
    """Splits AI text into headings, paragraphs, lists and tables."""
    items = []
    lines = clean_text(text).replace("\r\n", "\n").split("\n")
    index = 0

    while index < len(lines):
        line = lines[index].rstrip()
        stripped = line.strip()

        if not stripped:
            index += 1
            continue

        heading = re.match(r"^(#{1,4})\s+(.*)$", stripped)

        if heading:
            items.append(("h", len(heading.group(1)), heading.group(2).strip()))
            index += 1
            continue

        if stripped.startswith("|"):
            rows = []

            while index < len(lines) and lines[index].strip().startswith("|"):
                cells = [cell.strip() for cell in lines[index].strip().strip("|").split("|")]
                if not all(re.fullmatch(r":?-{2,}:?", cell) for cell in cells if cell):
                    rows.append(cells)
                index += 1

            if rows:
                items.append(("table", rows[0], rows[1:]))
            continue

        if re.match(r"^[-*•]\s+", stripped):
            bullets = []

            while index < len(lines) and re.match(r"^\s*[-*•]\s+", lines[index]):
                bullets.append(re.sub(r"^\s*[-*•]\s+", "", lines[index]).strip())
                index += 1

            items.append(("ul", bullets))
            continue

        if re.match(r"^\d+[.)]\s+", stripped):
            numbered = []

            while index < len(lines) and re.match(r"^\s*\d+[.)]\s+", lines[index]):
                numbered.append(re.sub(r"^\s*\d+[.)]\s+", "", lines[index]).strip())
                index += 1

            items.append(("ol", numbered))
            continue

        paragraph = [stripped]
        index += 1

        while index < len(lines) and lines[index].strip() and not re.match(
            r"^\s*(#{1,4}\s|\||[-*•]\s|\d+[.)]\s)", lines[index]
        ):
            paragraph.append(lines[index].strip())
            index += 1

        items.append(("p", " ".join(paragraph)))

    return items


def bold_runs(text: str) -> list:
    """[(text, bold)] for **bold** markers; other inline markdown is dropped."""
    text = re.sub(r"`([^`]*)`", r"\1", clean_text(text))
    runs = []

    for position, piece in enumerate(re.split(r"\*\*", text)):
        if piece:
            runs.append((piece, position % 2 == 1))

    return runs or [("", False)]


def numeric_cell(value):
    """A number for Excel when the cell is one ("1,250" becomes 1250), else the text."""
    text = clean_text(value).strip()

    if re.fullmatch(r"-?\d{1,3}(,\d{3})+(\.\d+)?|-?\d+(\.\d+)?", text):
        number = float(text.replace(",", ""))
        return int(number) if number.is_integer() and "." not in text else number

    if text in {"—", "-", ""}:
        return None

    return text


# --------------------------------------------------------------------- PDF


def build_pdf(content: dict, version_number: int) -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import (
        ListFlowable,
        ListItem,
        Paragraph,
        SimpleDocTemplate,
        Spacer,
        Table,
        TableStyle,
    )

    title = pdf_text(content.get("title", "Report"))
    buffer = io.BytesIO()

    page_width, _ = A4
    margin = 18 * mm
    available = page_width - 2 * margin

    document = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=margin,
        rightMargin=margin,
        topMargin=18 * mm,
        bottomMargin=18 * mm,
        title=title,
        author="InsightAI",
    )

    base = getSampleStyleSheet()
    teal = colors.HexColor(f"#{TEAL}")
    muted = colors.HexColor(f"#{MUTED}")

    styles = {
        "title": ParagraphStyle("t", parent=base["Title"], fontName="Helvetica-Bold", fontSize=21,
                                leading=25, alignment=0, spaceAfter=4),
        "meta": ParagraphStyle("m", parent=base["Normal"], fontSize=9, leading=12, textColor=muted,
                               spaceAfter=10),
        "h2": ParagraphStyle("h2", parent=base["Heading2"], fontName="Helvetica-Bold", fontSize=13,
                             leading=16, textColor=teal, spaceBefore=16, spaceAfter=6),
        "h3": ParagraphStyle("h3", parent=base["Heading3"], fontName="Helvetica-Bold", fontSize=10.5,
                             leading=13, spaceBefore=10, spaceAfter=3),
        "h4": ParagraphStyle("h4", parent=base["Heading4"], fontName="Helvetica-Bold", fontSize=9.5,
                             leading=12, spaceBefore=8, spaceAfter=2),
        "body": ParagraphStyle("b", parent=base["Normal"], fontSize=9.5, leading=13.5, spaceAfter=5),
        "small": ParagraphStyle("s", parent=base["Normal"], fontSize=8, leading=10.5, textColor=muted,
                                spaceAfter=4),
        "caption": ParagraphStyle("c", parent=base["Normal"], fontName="Helvetica-Bold", fontSize=8.5,
                                  leading=11, spaceBefore=6, spaceAfter=3),
    }

    def rich(text: str) -> str:
        escaped = html.escape(pdf_text(text), quote=False)
        escaped = re.sub(r"`([^`]*)`", r"\1", escaped)
        return re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", escaped)

    def tag(label: str) -> str:
        return f' <font size="7" color="#{MUTED}">[{html.escape(label)}]</font>' if label else ""

    def make_table(columns: list, rows: list):
        count = max(len(columns), 1)
        font = 7.2 if count > 7 else 8
        cell = ParagraphStyle("cell", parent=base["Normal"], fontSize=font, leading=font + 2.4)
        head = ParagraphStyle("head", parent=cell, fontName="Helvetica-Bold", textColor=colors.white)

        weights = []

        for column in range(count):
            longest = max(
                [len(clean_text(columns[column]))]
                + [min(len(clean_text(row[column])), 40) for row in rows if column < len(row)]
                or [8]
            )
            weights.append(max(longest, 6))

        total = sum(weights)
        widths = [max(available * weight / total, 13 * mm) for weight in weights]
        scale = available / sum(widths)
        widths = [width * scale for width in widths]

        data = [[Paragraph(rich(clean_text(column)), head) for column in columns]]

        for row in rows:
            padded = list(row) + [""] * (count - len(row))
            data.append([Paragraph(rich(clean_text(value) or "—"), cell) for value in padded[:count]])

        table = Table(data, colWidths=widths, repeatRows=1)
        style = [
            ("BACKGROUND", (0, 0), (-1, 0), teal),
            ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor(f"#{GRID}")),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("TOPPADDING", (0, 0), (-1, -1), 3),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
            ("LEFTPADDING", (0, 0), (-1, -1), 4),
            ("RIGHTPADDING", (0, 0), (-1, -1), 4),
        ]

        for row_index in range(2, len(data), 2):
            style.append(("BACKGROUND", (0, row_index), (-1, row_index), colors.HexColor(f"#{ROW_ALT}")))

        table.setStyle(TableStyle(style))
        return table

    def bullet_list(items: list, numbered: bool = False):
        return ListFlowable(
            [ListItem(Paragraph(rich(item), styles["body"]), leftIndent=14) for item in items],
            bulletType="1" if numbered else "bullet",
            bulletFontSize=8 if not numbered else 9,
            leftIndent=14,
        )

    def markdown_flowables(text: str) -> list:
        flow = []

        for item in parse_markdown(text):
            kind = item[0]

            if kind == "h":
                flow.append(Paragraph(rich(item[2]), styles["h3"] if item[1] <= 2 else styles["h4"]))
            elif kind == "p":
                flow.append(Paragraph(rich(item[1]), styles["body"]))
            elif kind == "ul":
                flow.append(bullet_list(item[1]))
            elif kind == "ol":
                flow.append(bullet_list(item[1], numbered=True))
            elif kind == "table":
                flow.append(make_table(item[1], item[2]))
                flow.append(Spacer(1, 6))

        return flow

    story = [
        Paragraph(rich(content.get("title", "Report")), styles["title"]),
        Paragraph(rich(report_meta_line(content, version_number)), styles["meta"]),
    ]

    for section in sections_of(content):
        story.append(Paragraph(rich(section.get("heading", "")), styles["h2"]))

        for block in blocks_of(section):
            kind = block.get("kind")
            label = origin_label(block)

            if kind == "paragraph":
                story.append(Paragraph(rich(block.get("text", "")) + tag(label), styles["body"]))

            elif kind == "bullets":
                story.append(bullet_list([clean_text(item) for item in block.get("items", [])]))

                if label:
                    story.append(Paragraph(tag(label).strip(), styles["small"]))

            elif kind == "table":
                if block.get("caption"):
                    story.append(Paragraph(rich(block["caption"]) + tag(label), styles["caption"]))

                story.append(make_table(block.get("columns", []), block.get("rows", [])))

                if not block.get("caption") and label:
                    story.append(Paragraph(tag(label).strip(), styles["small"]))

                story.append(Spacer(1, 6))

            elif kind == "narrative":
                if block.get("heading"):
                    story.append(Paragraph(rich(block["heading"]), styles["h3"]))

                note = ["AI interpretation"]

                if block.get("model"):
                    note.append(clean_text(block["model"]))
                if block.get("excerpt"):
                    note.append("excerpt")

                story.append(Paragraph(html.escape(pdf_text(" · ".join(note))), styles["small"]))
                story.extend(markdown_flowables(block.get("text", "")))

            elif kind == "checks":
                for item in block.get("items", []):
                    status = CHECK_LABELS.get(item.get("status"), "Note")
                    story.append(
                        Paragraph(
                            f'<b>[{status}]</b> <b>{html.escape(pdf_text(item.get("check", "")))}</b><br/>'
                            f'{html.escape(pdf_text(item.get("detail", "")))}',
                            styles["body"],
                        )
                    )

    story.append(Spacer(1, 14))
    story.append(Paragraph(html.escape(pdf_text(DISCLAIMER)), styles["small"]))

    short_title = title if len(title) <= 70 else f"{title[:67]}..."

    def footer(canvas, doc):
        canvas.saveState()
        canvas.setFont("Helvetica", 7.5)
        canvas.setFillColor(muted)
        canvas.drawString(margin, 10 * mm, f"InsightAI · {short_title}")
        canvas.drawRightString(page_width - margin, 10 * mm, f"Page {doc.page}")
        canvas.restoreState()

    document.build(story, onFirstPage=footer, onLaterPages=footer)
    return buffer.getvalue()


# -------------------------------------------------------------------- Word


def build_docx(content: dict, version_number: int) -> bytes:
    from docx import Document
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Pt, RGBColor

    document = Document()

    normal = document.styles["Normal"]
    normal.font.name = "Calibri"
    normal.font.size = Pt(10.5)

    muted = RGBColor.from_string(MUTED)

    def add_runs(paragraph, text: str, size=None, color=None, italic=False):
        for piece, bold in bold_runs(text):
            run = paragraph.add_run(piece)
            run.bold = bold
            run.italic = italic
            if size:
                run.font.size = Pt(size)
            if color is not None:
                run.font.color.rgb = color

    def add_tag(paragraph, label: str):
        if label:
            run = paragraph.add_run(f"  [{label}]")
            run.font.size = Pt(7.5)
            run.font.color.rgb = muted

    def shade(cell, fill: str):
        properties = cell._tc.get_or_add_tcPr()
        shading = OxmlElement("w:shd")
        shading.set(qn("w:val"), "clear")
        shading.set(qn("w:color"), "auto")
        shading.set(qn("w:fill"), fill)
        properties.append(shading)

    def add_table(columns: list, rows: list):
        count = max(len(columns), 1)
        table = document.add_table(rows=1, cols=count)
        table.style = "Table Grid"
        font_size = 7.5 if count > 7 else 8.5

        for position, column in enumerate(columns[:count]):
            cell = table.rows[0].cells[position]
            cell.text = ""
            run = cell.paragraphs[0].add_run(clean_text(column))
            run.bold = True
            run.font.size = Pt(font_size)
            run.font.color.rgb = RGBColor(255, 255, 255)
            shade(cell, TEAL)

        for row_index, row in enumerate(rows):
            cells = table.add_row().cells

            for position in range(count):
                value = clean_text(row[position]) if position < len(row) else ""
                cells[position].text = ""
                run = cells[position].paragraphs[0].add_run(value or "—")
                run.font.size = Pt(font_size)

                if row_index % 2 == 1:
                    shade(cells[position], ROW_ALT)

        document.add_paragraph()

    def add_markdown(text: str):
        for item in parse_markdown(text):
            kind = item[0]

            if kind == "h":
                document.add_heading(clean_text(item[2]), level=min(item[1] + 2, 4))
            elif kind == "p":
                add_runs(document.add_paragraph(), item[1])
            elif kind in {"ul", "ol"}:
                for entry in item[1]:
                    add_runs(
                        document.add_paragraph(style="List Bullet" if kind == "ul" else "List Number"),
                        entry,
                    )
            elif kind == "table":
                add_table(item[1], item[2])

    document.core_properties.title = clean_text(content.get("title", "Report"))
    document.core_properties.author = "InsightAI"

    document.add_heading(clean_text(content.get("title", "Report")), level=0)

    meta = document.add_paragraph()
    add_runs(meta, report_meta_line(content, version_number), size=9, color=muted)

    for section in sections_of(content):
        document.add_heading(clean_text(section.get("heading", "")), level=1)

        for block in blocks_of(section):
            kind = block.get("kind")
            label = origin_label(block)

            if kind == "paragraph":
                paragraph = document.add_paragraph()
                add_runs(paragraph, block.get("text", ""))
                add_tag(paragraph, label)

            elif kind == "bullets":
                for item in block.get("items", []):
                    add_runs(document.add_paragraph(style="List Bullet"), item)

                if label:
                    add_tag(document.add_paragraph(), label)

            elif kind == "table":
                if block.get("caption"):
                    caption = document.add_paragraph()
                    run = caption.add_run(clean_text(block["caption"]))
                    run.bold = True
                    run.font.size = Pt(9)
                    add_tag(caption, label)

                add_table(block.get("columns", []), block.get("rows", []))

                if not block.get("caption") and label:
                    add_tag(document.paragraphs[-1], label)

            elif kind == "narrative":
                if block.get("heading"):
                    document.add_heading(clean_text(block["heading"]), level=2)

                note = ["AI interpretation"]

                if block.get("model"):
                    note.append(clean_text(block["model"]))
                if block.get("excerpt"):
                    note.append("excerpt")

                add_runs(document.add_paragraph(), " · ".join(note), size=8, color=muted, italic=True)
                add_markdown(block.get("text", ""))

            elif kind == "checks":
                for item in block.get("items", []):
                    paragraph = document.add_paragraph()
                    status = paragraph.add_run(f"[{CHECK_LABELS.get(item.get('status'), 'Note')}] ")
                    status.bold = True
                    heading = paragraph.add_run(clean_text(item.get("check", "")))
                    heading.bold = True
                    paragraph.add_run("\n" + clean_text(item.get("detail", "")))

    closing = document.add_paragraph()
    add_runs(closing, DISCLAIMER, size=8, color=muted, italic=True)

    # Footer with a page number
    footer = document.sections[0].footer.paragraphs[0]
    footer.alignment = WD_ALIGN_PARAGRAPH.CENTER
    label = footer.add_run("InsightAI · page ")
    label.font.size = Pt(8)
    label.font.color.rgb = muted

    run = footer.add_run()
    run.font.size = Pt(8)
    run.font.color.rgb = muted

    for kind, text in (("begin", None), (None, "PAGE"), ("end", None)):
        if kind:
            element = OxmlElement("w:fldChar")
            element.set(qn("w:fldCharType"), kind)
        else:
            element = OxmlElement("w:instrText")
            element.set(qn("xml:space"), "preserve")
            element.text = text
        run._r.append(element)

    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


# ------------------------------------------------------------------- Excel


def build_xlsx(content: dict, version_number: int) -> bytes:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter

    workbook = Workbook()
    header_fill = PatternFill("solid", fgColor=TEAL)
    header_font = Font(bold=True, color="FFFFFF")
    wrap = Alignment(wrap_text=True, vertical="top")
    used_names = set()

    def sheet_name(text: str, fallback: str) -> str:
        base = re.sub(r"[\\/*?:\[\]]", " ", clean_text(text)).strip()[:28] or fallback
        name, number = base, 2

        while name.lower() in used_names:
            suffix = f" {number}"
            name = f"{base[: 31 - len(suffix)]}{suffix}"
            number += 1

        used_names.add(name.lower())
        return name

    def fit_columns(sheet, minimum=8, maximum=60):
        for column in sheet.columns:
            longest = max((len(str(cell.value)) for cell in column if cell.value is not None), default=0)
            sheet.column_dimensions[get_column_letter(column[0].column)].width = min(
                max(longest + 2, minimum), maximum
            )

    # Overview sheet
    overview = workbook.active
    overview.title = sheet_name("Overview", "Overview")
    overview["A1"] = clean_text(content.get("title", "Report"))
    overview["A1"].font = Font(bold=True, size=16)
    overview["A2"] = report_meta_line(content, version_number)
    overview["A2"].font = Font(color=MUTED)

    overview.append([])
    overview.append(["Section", "Sheet"])
    for cell in overview[4]:
        cell.fill = header_fill
        cell.font = header_font

    # Source analyses
    sources = content.get("sources") or []

    if sources:
        sheet = workbook.create_sheet(sheet_name("Sources", "Sources"))
        sheet.append(["Analysis", "Created", "Runs", "Models", "Data files"])

        for cell in sheet[1]:
            cell.fill, cell.font = header_fill, header_font

        for source in sources:
            sheet.append([
                clean_text(source.get("title", "")),
                format_date(source.get("created_at", "")),
                source.get("run_count", 0),
                ", ".join(clean_text(item) for item in source.get("models", [])),
                ", ".join(clean_text(item) for item in source.get("files", [])),
            ])

        sheet.freeze_panes = "A2"
        fit_columns(sheet)
        overview.append(["Source analyses", sheet.title])

    # Every table in the report becomes its own sheet of real numbers
    table_number = 0
    text_lines = []

    for section in sections_of(content):
        for block in blocks_of(section):
            kind = block.get("kind")

            if kind == "table":
                table_number += 1
                caption = clean_text(block.get("caption") or section.get("heading", ""))
                sheet = workbook.create_sheet(sheet_name(f"T{table_number} {caption}", f"Table {table_number}"))

                sheet.append([clean_text(column) for column in block.get("columns", [])])

                for cell in sheet[1]:
                    cell.fill, cell.font, cell.alignment = header_fill, header_font, wrap

                for row in block.get("rows", []):
                    sheet.append([numeric_cell(value) for value in row])

                sheet.freeze_panes = "A2"
                fit_columns(sheet)
                overview.append([f"{section.get('heading', '')}: {caption}", sheet.title])

                if origin_label(block):
                    sheet.cell(row=sheet.max_row + 2, column=1, value=f"Origin: {origin_label(block)}")

            elif kind == "narrative":
                text_lines.append((section.get("heading", ""), block))

    # Narrative / interpretation text
    if text_lines:
        sheet = workbook.create_sheet(sheet_name("AI text", "AI text"))
        sheet.append(["Section", "Heading", "Origin", "Text"])

        for cell in sheet[1]:
            cell.fill, cell.font = header_fill, header_font

        for heading, block in text_lines:
            sheet.append([
                clean_text(heading),
                clean_text(block.get("heading", "")),
                "AI interpretation" + (f" ({clean_text(block['model'])})" if block.get("model") else ""),
                clean_text(block.get("text", ""))[:32000],
            ])

        for row in sheet.iter_rows(min_row=2):
            for cell in row:
                cell.alignment = wrap

        sheet.column_dimensions["A"].width = 24
        sheet.column_dimensions["B"].width = 30
        sheet.column_dimensions["C"].width = 26
        sheet.column_dimensions["D"].width = 110
        sheet.freeze_panes = "A2"
        overview.append(["AI text", sheet.title])

    # Validation checks
    checks = [
        item
        for section in sections_of(content)
        for block in blocks_of(section)
        if block.get("kind") == "checks"
        for item in block.get("items", [])
    ]

    if checks:
        sheet = workbook.create_sheet(sheet_name("Validation", "Validation"))
        sheet.append(["Status", "Check", "Detail"])

        for cell in sheet[1]:
            cell.fill, cell.font = header_fill, header_font

        for item in checks:
            sheet.append([
                CHECK_LABELS.get(item.get("status"), "Note"),
                clean_text(item.get("check", "")),
                clean_text(item.get("detail", "")),
            ])

        for row in sheet.iter_rows(min_row=2):
            for cell in row:
                cell.alignment = wrap

        sheet.column_dimensions["A"].width = 10
        sheet.column_dimensions["B"].width = 44
        sheet.column_dimensions["C"].width = 90
        sheet.freeze_panes = "A2"
        overview.append(["Validation", sheet.title])

    overview.append([])
    overview.append([DISCLAIMER])
    overview.column_dimensions["A"].width = 60
    overview.column_dimensions["B"].width = 36

    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


# ------------------------------------------------------------------ public

EXPORTERS = {
    "pdf": (build_pdf, "application/pdf", "reportlab", "ReportLab"),
    "docx": (
        build_docx,
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "docx",
        "python-docx",
    ),
    "xlsx": (
        build_xlsx,
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "openpyxl",
        "openpyxl",
    ),
}
