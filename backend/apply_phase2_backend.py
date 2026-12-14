"""
Phase 3 backend: routes animated charts (animated_scatter, animated_3d, animated_surface) to
chart_builder4d.py. Save chart_builder4d.py in this folder first.

Run once from the backend folder:  python apply_phase3_backend.py
Nothing is written unless the expected line is found exactly once.
"""

from pathlib import Path
import sys

folder = Path(__file__).resolve().parent
builder = folder / "chart_builder.py"

if not builder.exists():
    sys.exit("chart_builder.py is missing from the backend folder.")

if not (folder / "chart_builder4d.py").exists():
    sys.exit("Save chart_builder4d.py in the backend folder first, then run this again.")

text = builder.read_text(encoding="utf-8")

if "chart_builder4d" in text:
    sys.exit("Phase 3 is already connected. Nothing was written.")

anchor = '    if spec.get("chart") in {"scatter3d", "surface", "mesh", "contour"}:\n'
count = text.count(anchor)

if count != 1:
    sys.exit(f"The 3D routing line was found {count} times (needs 1). Nothing was written. Send chart_builder.py to the assistant.")

delegate = (
    '    if spec.get("chart") in {"animated_scatter", "animated_3d", "animated_surface"}:\n'
    "        try:\n"
    "            from .chart_builder4d import build_four_d\n"
    "        except ImportError:\n"
    "            from chart_builder4d import build_four_d\n"
    "\n"
    "        return build_four_d(frame, spec)\n"
    "\n"
    + anchor
)

builder.write_text(text.replace(anchor, delegate), encoding="utf-8")
print("chart_builder.py updated: animated charts are routed to the 4D builder. Restart the backend.")