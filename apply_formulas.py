"""
Adds the Formulas section and Python formula evaluation.

Create these two files first (copy them from the assistant's message):
    backend/formula_engine.py
    frontend/app/components/FormulasRibbon.tsx

Then run once from the repository root:
    python apply_formulas.py

Every edit is checked first. If an expected line is missing or repeated, nothing is written.
"""

from pathlib import Path
import sys

ROOT = Path.cwd()
FORMULA_ENGINE = ROOT / "backend" / "formula_engine.py"
RIBBON = ROOT / "frontend" / "app" / "components" / "FormulasRibbon.tsx"
DATA_OPERATIONS = ROOT / "backend" / "data_operations.py"
OPERATIONS_TS = ROOT / "frontend" / "lib" / "operations.ts"
EXPLORER = ROOT / "frontend" / "app" / "components" / "DataExplorer.tsx"


def plan(path: Path, pairs: list) -> str:
    if not path.exists():
        sys.exit(f"{path} was not found. Run this script from the repository root.")

    text = path.read_text(encoding="utf-8")

    for old, new in pairs:
        count = text.count(old)

        if count != 1:
            sys.exit(f"{path.name}: an expected line was found {count} times (needs 1). Nothing was written.")

        text = text.replace(old, new)

    return text


DATA_OPERATIONS_EDITS = [
    (
        'import numpy as np\nimport pandas as pd\n\nOPERATION_OPS = {"calculate", "convert_units", "running", "flag", "charge_balance", "hardness", "to_utm"}\n',
        'import numpy as np\nimport pandas as pd\n\n'
        'try:\n'
        '    from .formula_engine import evaluate as evaluate_formula\n'
        'except ImportError:\n'
        '    from formula_engine import evaluate as evaluate_formula\n\n'
        'OPERATION_OPS = {"calculate", "convert_units", "running", "flag", "charge_balance", "hardness", "to_utm", "formula"}\n',
    ),
    (
        '    if op == "to_utm":\n        return _to_utm(frame, step)\n',
        '    if op == "to_utm":\n        return _to_utm(frame, step)\n'
        '    if op == "formula":\n'
        '        result = evaluate_formula(frame, step.get("expression", ""))\n'
        '        return _place(frame, _name(step, "Formula result"), result)\n',
    ),
]

OPERATIONS_TS_EDITS = [
    (
        'export type OperationStep =\n  | { op: "calculate";',
        'export type OperationStep =\n  | { op: "formula"; expression: string; new_column: string }\n  | { op: "calculate";',
    ),
    (
        '    case "to_utm":\n',
        '    case "formula":\n'
        '      return `${step.new_column} = ${step.expression.replace(/^=/, "")}`;\n'
        '    case "to_utm":\n',
    ),
]

EXPLORER_EDITS = [
    (
        'import { OperationsDialog, type ActionId } from "./OperationsDialog";\n',
        'import { OperationsDialog, type ActionId } from "./OperationsDialog";\n'
        'import { FormulasRibbon } from "./FormulasRibbon";\n',
    ),
    (
        '''      {table && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button className={tool === "none" ? "primary-button" : "secondary-button"} style={toolButton} onClick={() => setTool("none")}>
            Browse
          </button>
          <button className={tool === "clean" ? "primary-button" : "secondary-button"} style={toolButton} onClick={() => setTool("clean")}>
            Clean &amp; shape{transforms.length ? ` (${transforms.length})` : ""}
          </button>
          <button className={tool === "elevation" ? "primary-button" : "secondary-button"} style={toolButton} onClick={() => setTool("elevation")}>
            Calculate elevation
          </button>
          <button className={tool === "coordinates" ? "primary-button" : "secondary-button"} style={toolButton} onClick={() => setTool("coordinates")}>
            Compare locations
          </button>
          <button className="secondary-button" style={toolButton} onClick={toggleSummary}>
            {showSummary ? "Hide column summary" : "Column summary"}
          </button>
        </div>
      )}
''',
        '''      {table && (
        <FormulasRibbon
          tool={tool}
          onTool={setTool}
          transformsCount={transforms.length}
          showSummary={showSummary}
          onToggleSummary={toggleSummary}
          columns={table.columns}
          fileId={fileId}
          sheet={query.sheet}
          onApplied={afterOperation}
        />
      )}
''',
    ),
]


def main() -> None:
    for required in (FORMULA_ENGINE, RIBBON):
        if not required.exists():
            sys.exit(f"Create {required.relative_to(ROOT)} first (see the assistant's message), then run this again.")

    writes = {}

    if "formula_engine" in DATA_OPERATIONS.read_text(encoding="utf-8"):
        print("data_operations.py: already patched, skipped.")
    else:
        writes[DATA_OPERATIONS] = plan(DATA_OPERATIONS, DATA_OPERATIONS_EDITS)

    if '"formula"' in OPERATIONS_TS.read_text(encoding="utf-8"):
        print("operations.ts: already patched, skipped.")
    else:
        writes[OPERATIONS_TS] = plan(OPERATIONS_TS, OPERATIONS_TS_EDITS)

    if "FormulasRibbon" in EXPLORER.read_text(encoding="utf-8"):
        print("DataExplorer.tsx: already patched, skipped.")
    else:
        writes[EXPLORER] = plan(EXPLORER, EXPLORER_EDITS)

    for path, text in writes.items():
        path.write_text(text, encoding="utf-8")
        print(f"Updated {path.relative_to(ROOT)}")

    print("Done. Restart the backend, then restart the frontend and reload with Ctrl+F5.")


if __name__ == "__main__":
    main()