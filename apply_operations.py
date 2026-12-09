"""
Connects the operations to the existing Data Explorer. Run once from the repository root
(the folder that contains backend/ and frontend/):

    python apply_operations.py

Every edit is checked first. If an expected line is missing or appears more than once,
the script stops and writes nothing. Running it twice does nothing the second time.
"""

from pathlib import Path
import sys

ROOT = Path.cwd()
ENGINE = ROOT / "backend" / "data_engine.py"
ROUTES = ROOT / "backend" / "data_routes.py"
REQUIREMENTS = ROOT / "backend" / "requirements.txt"
EXPLORER = ROOT / "frontend" / "app" / "components" / "DataExplorer.tsx"


def plan(path: Path, pairs: list) -> str:
    """Returns the edited text. Stops if any anchor does not appear exactly once."""
    if not path.exists():
        sys.exit(f"{path} was not found. Run this script from the repository root.")

    text = path.read_text(encoding="utf-8")

    for old, new in pairs:
        count = text.count(old)

        if count != 1:
            sys.exit(f"{path.name}: an expected line was found {count} times (needs 1). Nothing was written.")

        text = text.replace(old, new)

    return text


ENGINE_EDITS = [
    (
        '    "drop_rows_with_only", "fill_missing", "cast_type", "calculate_elevation",\n}\n',
        '    "drop_rows_with_only", "fill_missing", "cast_type", "calculate_elevation",\n'
        '    "calculate", "convert_units", "running", "flag", "charge_balance", "hardness", "to_utm",\n}\n',
    ),
    (
        'import numpy as np\nimport pandas as pd\n\nTABLE_EXTENSIONS = {".csv", ".xlsx", ".xls"}\n',
        'import numpy as np\nimport pandas as pd\n\n'
        'try:\n'
        '    from .data_operations import OPERATION_OPS, apply_operation, selection_statistics\n'
        'except ImportError:\n'
        '    from data_operations import OPERATION_OPS, apply_operation, selection_statistics\n\n'
        'TABLE_EXTENSIONS = {".csv", ".xlsx", ".xls"}\n',
    ),
    (
        '        return calculate_elevation(frame, step["collar_column"], step["water_column"], step.get("new_column", "Elevation"))\n\n'
        '    raise ValueError(f"Unknown step: {op}")\n',
        '        return calculate_elevation(frame, step["collar_column"], step["water_column"], step.get("new_column", "Elevation"))\n\n'
        '    if op in OPERATION_OPS:\n'
        '        return apply_operation(frame, step)\n\n'
        '    raise ValueError(f"Unknown step: {op}")\n',
    ),
]

ROUTES_ADDITION = '''

# ------------------------------------------------------ selection statistics

class SelectionRequest(BaseModel):
    rows: list = Field(default_factory=list)


@router.post("/selection-stats")
def selection_stats(body: SelectionRequest, user=Depends(get_current_user)):
    """Statistics for the selected cells. The browser sends the selected values; Python calculates them and nothing is stored."""
    return data_engine.selection_statistics(body.rows)
'''

EXPLORER_EDITS = [
    (
        'import { SelectableTable } from "./SelectableTable";\n',
        'import { SelectableTable, type Selection } from "./SelectableTable";\n'
        'import { OperationsDialog, type ActionId } from "./OperationsDialog";\n'
        'import { describeOperation, type OperationStep } from "../../lib/operations";\n',
    ),
    (
        '  const [exportFormat, setExportFormat] = useState<ExportFormat>("csv");\n',
        '  const [exportFormat, setExportFormat] = useState<ExportFormat>("csv");\n'
        '  const [action, setAction] = useState<{ id: ActionId; selection: Selection } | null>(null);\n\n'
        '  // After a calculation, conversion or flag: reload the rows and refresh the saved steps list.\n'
        '  function afterOperation() {\n'
        '    reload();\n'
        '    getTransforms(fileId, query.sheet)\n'
        '      .then((result) => setTransformsList(result.transforms))\n'
        '      .catch(() => undefined);\n'
        '  }\n',
    ),
    (
        '      return JSON.stringify(step);\n',
        '      return describeOperation(step as OperationStep);\n',
    ),
    (
        '      {table && <SelectableTable table={table} sort={query.sort} desc={query.desc} onSort={sortBy} />}\n',
        '      {table && (\n'
        '        <SelectableTable\n'
        '          table={table}\n'
        '          sort={query.sort}\n'
        '          desc={query.desc}\n'
        '          onSort={sortBy}\n'
        '          onAction={(id, selection) => setAction({ id: id as ActionId, selection })}\n'
        '        />\n'
        '      )}\n\n'
        '      {table && action && (\n'
        '        <OperationsDialog\n'
        '          actionId={action.id}\n'
        '          selection={action.selection}\n'
        '          fileId={fileId}\n'
        '          sheet={query.sheet}\n'
        '          columns={table.columns}\n'
        '          onClose={() => setAction(null)}\n'
        '          onApplied={afterOperation}\n'
        '          onExportView={exportNow}\n'
        '          onSendToChat={backToChat}\n'
        '        />\n'
        '      )}\n',
    ),
]


def main() -> None:
    writes = {}

    if "OPERATION_OPS" in ENGINE.read_text(encoding="utf-8"):
        print("data_engine.py: already patched, skipped.")
    else:
        writes[ENGINE] = plan(ENGINE, ENGINE_EDITS)

    routes_text = ROUTES.read_text(encoding="utf-8")

    if "selection-stats" in routes_text:
        print("data_routes.py: already patched, skipped.")
    else:
        writes[ROUTES] = routes_text.rstrip("\n") + "\n" + ROUTES_ADDITION

    if REQUIREMENTS.exists():
        requirements = REQUIREMENTS.read_text(encoding="utf-8")

        if "pyproj" in requirements.lower():
            print("requirements.txt: pyproj already listed, skipped.")
        else:
            writes[REQUIREMENTS] = requirements.rstrip("\n") + "\npyproj\n"
    else:
        print("requirements.txt not found: add pyproj to your backend requirements by hand.")

    if "OperationsDialog" in EXPLORER.read_text(encoding="utf-8"):
        print("DataExplorer.tsx: already patched, skipped.")
    else:
        writes[EXPLORER] = plan(EXPLORER, EXPLORER_EDITS)

    for path, text in writes.items():
        path.write_text(text, encoding="utf-8")
        print(f"Updated {path.relative_to(ROOT)}")

    print("Done. Now add the new files listed below, then restart the backend.")


if __name__ == "__main__":
    main()