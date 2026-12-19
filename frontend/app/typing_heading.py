"""
Keeps one globe on the Geological Maps page: removes the EarthGlobe view, so the Cesium map
(GeoMapView) is the only one and sits at the top. Run once from frontend/app:
    python single_globe.py
"""

from pathlib import Path
import sys

page = Path(__file__).resolve().parent / "page.tsx"

if not page.exists():
    sys.exit("page.tsx was not found. Run this from frontend/app.")

text = page.read_text(encoding="utf-8")

if "<EarthGlobe />" not in text and 'import { EarthGlobe }' not in text:
    sys.exit("The second globe is already removed. Nothing was written.")


def replace_once(source: str, old: str, new: str, label: str) -> str:
    count = source.count(old)

    if count != 1:
        sys.exit(f"{label}: found {count} times (needs 1). Nothing was written. Send page.tsx to the assistant.")

    return source.replace(old, new)


text = replace_once(
    text,
    '                  <EarthGlobe />\n                  <GeoMapView />\n',
    '                  <GeoMapView />\n',
    "geological maps view",
)

text = replace_once(
    text,
    'import { EarthGlobe } from "./components/EarthGlobe";\n',
    "",
    "import",
)

page.write_text(text, encoding="utf-8")
print("Done: one globe on the Geological Maps page, the Cesium map at the top.")