"""
Adds the chart routes (/data/viz/schema and /data/viz/chart) to data_routes.py.
Run once from the backend folder:  python add_chart_routes.py
Nothing is written unless the helpers it needs are present.
"""

from pathlib import Path
import sys

folder = Path(__file__).resolve().parent
routes = folder / "data_routes.py"
builder = folder / "chart_builder.py"

if not builder.exists():
    sys.exit("chart_builder.py is missing from the backend folder. Create it first, then run this again.")

text = routes.read_text(encoding="utf-8")

if "/viz/schema" in text and "/viz/chart" in text:
    print("The chart routes are already in data_routes.py. Restart the backend.")
    sys.exit(0)

for needed in ("def _tables", "def _cleaned_table", "@router.post(\"/quick-calc\")", "Field"):
    if needed not in text:
        sys.exit(f"data_routes.py does not contain '{needed}'. Nothing was written. Send data_routes.py to the assistant.")

block = '''

# ------------------------------------------------------------ visualization

try:
    from .chart_builder import build_chart, detect_schema
except ImportError:
    from chart_builder import build_chart, detect_schema


class ChartRequest(BaseModel):
    file_id: str
    sheet: str = ""
    spec: dict = Field(default_factory=dict)


@router.get("/viz/schema")
def viz_schema(file_id: str, sheet: str = "", user=Depends(get_current_user)):
    """The columns of the cleaned view, with their detected types."""
    tables, _ = _tables(file_id, user.id)
    frame, name, _ = _cleaned_table(tables, sheet, file_id)
    return {"sheet": name, "rows": len(frame), "fields": detect_schema(frame)}


@router.post("/viz/chart")
def viz_chart(body: ChartRequest, user=Depends(get_current_user)):
    """Builds one interactive chart from the cleaned view. Python does the calculation."""
    tables, _ = _tables(body.file_id, user.id)
    frame, name, _ = _cleaned_table(tables, body.sheet, body.file_id)

    try:
        result = build_chart(frame, body.spec)
    except (ValueError, KeyError, TypeError) as error:
        raise HTTPException(status_code=422, detail=str(error))

    return {"sheet": name, **result}
'''

routes.write_text(text.rstrip("\n") + "\n" + block, encoding="utf-8")
print("data_routes.py updated: the chart routes are added. Restart the backend.")