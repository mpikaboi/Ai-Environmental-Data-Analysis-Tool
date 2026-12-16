"""
Shows which renderer drew the scientific view, and the reason if PyVista could not be used.
Run once from frontend/app/components:  python apply_render_note.py
"""

from pathlib import Path
import sys

components = Path(__file__).resolve().parent
studio = components / "ChartStudio.tsx"
charts = components.parent.parent / "lib" / "charts.ts"

for needed in (studio, charts):
    if not needed.exists():
        sys.exit(f"{needed} was not found. Run this from frontend/app/components.")

studio_text = studio.read_text(encoding="utf-8")
charts_text = charts.read_text(encoding="utf-8")

if "rendered.renderer" in studio_text:
    sys.exit("This change is already applied. Nothing was written.")

old_type = "export type ScientificRender = {\n  sheet: string;\n  png: string;\n  points: number;\n  mode: string;\n};"
new_type = (
    "export type ScientificRender = {\n  sheet: string;\n  png: string;\n  points: number;\n  mode: string;\n"
    "  renderer?: string;\n  note?: string;\n};"
)

if charts_text.count(old_type) != 1:
    sys.exit("The ScientificRender type was not found once in lib/charts.ts. Nothing was written.")

charts_text = charts_text.replace(old_type, new_type)

anchor = "{rendered.points.toLocaleString()} points · {rendered.mode}"

if studio_text.count(anchor) != 1:
    sys.exit("The render caption was not found once in ChartStudio.tsx. Nothing was written.")

studio_text = studio_text.replace(anchor, anchor + ' · drawn with {rendered.renderer ?? "pyvista"}', 1)

position = studio_text.index("drawn with {rendered.renderer")
closing = studio_text.index("</small>", position) + len("</small>")
note = '\n              {rendered.note && <small style={{ color: "#d6a536" }}>{rendered.note}</small>}'
studio_text = studio_text[:closing] + note + studio_text[closing:]

charts.write_text(charts_text, encoding="utf-8")
studio.write_text(studio_text, encoding="utf-8")
print("Done: the studio shows which renderer drew the view, and why.")