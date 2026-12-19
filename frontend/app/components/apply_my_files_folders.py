"""
Adds contour controls to the Analytics Studio: interval, minimum, maximum, major line spacing,
fill and labels. Run once from frontend/app/components:  python contour_controls_ui.py
"""

from pathlib import Path
import sys

components = Path(__file__).resolve().parent
studio = components / "ChartStudio.tsx"
charts = components.parent.parent / "lib" / "charts.ts"

for required in (studio, charts):
    if not required.exists():
        sys.exit(f"{required} was not found. Run this from frontend/app/components.")

studio_text = studio.read_text(encoding="utf-8")
charts_text = charts.read_text(encoding="utf-8")

if "contourInterval" in studio_text:
    sys.exit("Contour controls are already in the studio. Nothing was written.")


def replace_once(source: str, old: str, new: str, label: str) -> str:
    count = source.count(old)

    if count != 1:
        sys.exit(f"{label}: found {count} times (needs 1). Nothing was written. Send the file to the assistant.")

    return source.replace(old, new)


charts_text = replace_once(
    charts_text,
    "  camera?: Camera;\n",
    "  camera?: Camera;\n"
    "  contour_interval?: number;\n"
    "  contour_min?: number;\n"
    "  contour_max?: number;\n"
    "  contour_fill?: boolean;\n"
    "  contour_labels?: boolean;\n"
    "  major_every?: number;\n",
    "ChartSpec type",
)

studio_text = replace_once(
    studio_text,
    '  const [colourscale, setColourscale] = useState("Viridis");\n',
    '  const [colourscale, setColourscale] = useState("Viridis");\n'
    '  const [contourInterval, setContourInterval] = useState("");\n'
    '  const [contourMin, setContourMin] = useState("");\n'
    '  const [contourMax, setContourMax] = useState("");\n'
    '  const [majorEvery, setMajorEvery] = useState("5");\n'
    "  const [contourFill, setContourFill] = useState(true);\n"
    "  const [contourLabels, setContourLabels] = useState(true);\n",
    "state",
)

studio_text = replace_once(
    studio_text,
    "              {needs.camera && (\n",
    '              {chart === "contour" && (\n'
    "                <>\n"
    '                  <label style={{ display: "grid", gap: 6 }}>\n'
    '                    <span style={sectionLabel}>Interval between lines</span>\n'
    '                    <input type="number" min={0} step="any" value={contourInterval} placeholder="Auto"\n'
    '                      onChange={(event) => setContourInterval(event.target.value)} style={{ ...inputStyle, width: 120 }} />\n'
    "                  </label>\n"
    '                  <label style={{ display: "grid", gap: 6 }}>\n'
    '                    <span style={sectionLabel}>Minimum</span>\n'
    '                    <input type="number" step="any" value={contourMin} placeholder="Data minimum"\n'
    '                      onChange={(event) => setContourMin(event.target.value)} style={{ ...inputStyle, width: 130 }} />\n'
    "                  </label>\n"
    '                  <label style={{ display: "grid", gap: 6 }}>\n'
    '                    <span style={sectionLabel}>Maximum</span>\n'
    '                    <input type="number" step="any" value={contourMax} placeholder="Data maximum"\n'
    '                      onChange={(event) => setContourMax(event.target.value)} style={{ ...inputStyle, width: 130 }} />\n'
    "                  </label>\n"
    '                  <label style={{ display: "grid", gap: 6 }}>\n'
    '                    <span style={sectionLabel}>Major line every</span>\n'
    '                    <input type="number" min={0} max={50} value={majorEvery} placeholder="0 = off"\n'
    '                      onChange={(event) => setMajorEvery(event.target.value)} style={{ ...inputStyle, width: 110 }} />\n'
    "                  </label>\n"
    '                  <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>\n'
    '                    <input type="checkbox" checked={contourFill} onChange={(event) => setContourFill(event.target.checked)} />\n'
    "                    Fill between contours\n"
    "                  </label>\n"
    '                  <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>\n'
    '                    <input type="checkbox" checked={contourLabels} onChange={(event) => setContourLabels(event.target.checked)} />\n'
    "                    Label contours\n"
    "                  </label>\n"
    "                </>\n"
    ")}\n"
    "              {needs.camera && (\n",
    "settings panel",
)

studio_text = replace_once(
    studio_text,
    "      camera: needs.camera ? camera : undefined,\n",
    "      camera: needs.camera ? camera : undefined,\n"
    '      contour_interval: chart === "contour" && contourInterval ? Number(contourInterval) : undefined,\n'
    '      contour_min: chart === "contour" && contourMin ? Number(contourMin) : undefined,\n'
    '      contour_max: chart === "contour" && contourMax ? Number(contourMax) : undefined,\n'
    '      contour_fill: chart === "contour" ? contourFill : undefined,\n'
    '      contour_labels: chart === "contour" ? contourLabels : undefined,\n'
    '      major_every: chart === "contour" && majorEvery !== "" ? Number(majorEvery) : undefined,\n',
    "spec",
)

charts.write_text(charts_text, encoding="utf-8")
studio.write_text(studio_text, encoding="utf-8")
print("Done: the Analytics Studio has contour controls. Restart the frontend.")