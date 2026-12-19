"""
Turns a built chart into plain text the AI chat can read: the chart type, the variables and
filters used, the statistics and gridding check Python calculated, and the values shown.
The chat is told to interpret only these numbers.
"""

from __future__ import annotations

CHART_LABELS = {
    "histogram": "Histogram", "box": "Box plot", "scatter": "Scatter", "line": "Line", "bar": "Bar",
    "heatmap": "Heatmap", "contour": "Contour", "scatter3d": "3D scatter", "surface": "3D surface",
    "mesh": "3D mesh", "animated_scatter": "Animated scatter", "animated_3d": "Animated 3D",
    "animated_surface": "Animated surface",
}
ROLES = (("x", "X axis"), ("y", "Y axis"), ("z", "Z axis"), ("time", "Time"), ("colour", "Colour"), ("size", "Size"))
MAX_STAT_LINES = 20
MAX_SERIES_POINTS = 40


def chart_title(spec: dict, file_name: str) -> str:
    return f"{CHART_LABELS.get(spec.get('chart'), 'Chart')} from {file_name}"


def _fmt(value) -> str:
    if isinstance(value, float):
        return f"{value:,.6g}"
    return str(value)


def _series_lines(figure: dict) -> list:
    lines = []

    for trace in figure.get("data", []):
        kind = trace.get("type")
        x = trace.get("x") or []
        y = trace.get("y") or []

        if not x or not y:
            continue

        if kind == "bar":
            label = f"Bars ({trace.get('name') or 'values'})"
        elif kind == "scatter" and "lines" in str(trace.get("mode", "")):
            label = f"Line ({trace.get('name') or 'series'})"
        else:
            continue

        lines.append(label + ":")

        for xi, yi in list(zip(x, y))[:MAX_SERIES_POINTS]:
            lines.append(f"  {xi}: {_fmt(yi)}")

    return lines


def chart_summary(spec: dict, built: dict, file_name: str, sheet: str) -> str:
    lines = [
        f"CHART ATTACHED FROM ANALYTICS: {chart_title(spec, file_name)} (sheet {sheet or 'first sheet'})",
        f"Rows used: {built.get('rows_used', 0):,} of {built.get('rows_total', 0):,}",
    ]

    axes = [f"{label} = {spec[key]}" for key, label in ROLES if spec.get(key)]

    if axes:
        lines.append("Variables: " + "; ".join(axes))

    if spec.get("aggregate"):
        lines.append(f"Summarised with: {spec['aggregate']}")

    if spec.get("row_start") or spec.get("row_end"):
        lines.append(f"Row range: {spec.get('row_start') or 1} to {spec.get('row_end') or 'last'}")

    filters = spec.get("filters") or []

    if filters:
        lines.append("Filters: " + "; ".join(f"{item['column']} {item['op']} {item['value']}" for item in filters))

    if spec.get("columns"):
        lines.append("Columns used: " + ", ".join(spec["columns"]))

    if built.get("warnings"):
        lines.append("Notes from the chart: " + " | ".join(built["warnings"]))

    stats = built.get("stats") or []
    checks = [row for row in stats if row.get("variable") == "Gridding check"]
    others = [row for row in stats if row.get("variable") != "Gridding check"]

    lines.append("")
    lines.append("STATISTICS (calculated by Python):")

    for row in others[:MAX_STAT_LINES]:
        parts = [f"{key}={_fmt(value)}" for key, value in row.items() if value not in (None, "")]
        lines.append("- " + ", ".join(parts))

    if checks:
        lines.append("")
        lines.append("GRIDDING CHECK (how the surface was made, and how well it fits the samples):")

        for key, value in checks[0].items():
            if key != "variable" and value not in (None, ""):
                lines.append(f"- {key}: {_fmt(value)}")

    series = _series_lines(built.get("figure", {}))

    if series:
        lines.append("")
        lines.append("VALUES SHOWN IN THE CHART:")
        lines.extend(series)

    lines.append("")
    lines.append(
        "Interpret only the numbers listed above. Say when a conclusion depends on a limitation shown here "
        "(blank cells, sampling, grouping, interpolation coverage, few points). The chart image itself is not attached."
    )
    return "\n".join(lines)
