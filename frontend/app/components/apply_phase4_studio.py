"""
Phase 4 studio: places the Visualization assistant at the top of the Analytics Studio, and
adds Apply to studio, which fills the studio's choices from a suggestion.

Run once from frontend/app/components:  python apply_phase4_studio.py
"""

from pathlib import Path
import sys

path = Path(__file__).resolve().parent / "ChartStudio.tsx"

if not path.exists():
    sys.exit(f"ChartStudio.tsx was not found in {path.parent}. Save this script in the components folder.")

text = path.read_text(encoding="utf-8")

if "VizAssistant" in text:
    sys.exit("The assistant is already in the studio. Nothing was written.")


def replace_once(source: str, old: str, new: str, label: str) -> str:
    count = source.count(old)

    if count != 1:
        sys.exit(f"{label}: found {count} times (needs 1). Nothing was written. Send ChartStudio.tsx to the assistant.")

    return source.replace(old, new)


text = replace_once(
    text,
    'import { ColumnChecklist } from "./ColumnChecklist";\n',
    'import { ColumnChecklist } from "./ColumnChecklist";\nimport { VizAssistant } from "./VizAssistant";\n',
    "import",
)

text = replace_once(
    text,
    "  function chooseCategory(next: Category) {\n",
    "  /** Puts a suggested chart into the studio. Nothing is drawn until Build chart is pressed. */\n"
    "  function applySuggestion(spec: ChartSpec) {\n"
    "    const owner = CATEGORIES.find((item) => item.charts?.includes(spec.chart)) ?? CATEGORIES[0];\n"
    "\n"
    "    setCategoryId(owner.id);\n"
    "    setChart(spec.chart);\n"
    "    setAssign({\n"
    '      x: spec.x ?? "",\n'
    '      y: spec.y ?? "",\n'
    '      z: spec.z ?? "",\n'
    '      time: spec.time ?? "",\n'
    '      colour: spec.colour ?? "",\n'
    '      size: spec.size ?? "",\n'
    "    });\n"
    "\n"
    "    if (spec.aggregate) setAggregate(spec.aggregate);\n"
    "    setTrendline(false);\n"
    "    setResult(null);\n"
    "  }\n"
    "\n"
    "  function chooseCategory(next: Category) {\n",
    "apply function",
)

text = replace_once(
    text,
    "      {fields.length > 0 && (\n        <>\n          {/* 1. SELECT VISUALIZATION */}\n",
    "      {datasetId && fields.length > 0 && (\n"
    "        <VizAssistant\n"
    '          datasetId={datasetId}\n'
    '          sheet=""\n'
    "          result={result}\n"
    "          currentSpec={currentSpec}\n"
    "          onApply={applySuggestion}\n"
    "        />\n"
    "      )}\n"
    "\n"
    "      {fields.length > 0 && (\n        <>\n          {/* 1. SELECT VISUALIZATION */}\n",
    "assistant placement",
)

path.write_text(text, encoding="utf-8")
print("ChartStudio.tsx updated: the visualization assistant is at the top of the studio.")