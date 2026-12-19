"""
Universal chart builder: schema detection, the user's column and row choices, and interactive
Plotly charts. Charts are built from the same cleaned view the Data Explorer shows.
Python does every calculation. The browser only draws the figure that is returned.
"""

from __future__ import annotations

import json
import math

import numpy as np
import pandas as pd
import plotly.graph_objects as go

CHART_TYPES = {"histogram", "scatter", "line", "bar", "heatmap", "box"}
AGGREGATES = {"mean", "median", "sum", "count", "min", "max"}
FILTER_OPS = {"=", "!=", ">", "<", ">=", "<=", "contains"}
MAX_POINTS = 50_000
MAX_CATEGORIES = 40
MAX_STAT_ROWS = 60


def _round(value) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None

    return round(number, 6) if math.isfinite(number) else None


def _column(frame: pd.DataFrame, name: str):
    wanted = str(name).strip()

    for label in frame.columns:
        if str(label) == wanted:
            return label

    lowered = wanted.lower()

    for label in frame.columns:
        if str(label).strip().lower() == lowered:
            return label

    raise ValueError(f'The column "{wanted}" is not in the selected data.')


def _label(frame: pd.DataFrame, name):
    return _column(frame, name) if name else None


def _numeric(frame: pd.DataFrame, label) -> pd.Series:
    return pd.to_numeric(frame[label], errors="coerce")


def field_kind(series: pd.Series) -> str:
    present = series.dropna()
    present = present[present.astype(str).str.strip() != ""]

    if present.empty:
        return "empty"

    if pd.to_numeric(present, errors="coerce").notna().mean() >= 0.9:
        return "numeric"

    if pd.to_datetime(present, errors="coerce").notna().mean() >= 0.9:
        return "datetime"

    if present.nunique() <= 50:
        return "categorical"

    return "text"


def detect_schema(frame: pd.DataFrame) -> list[dict]:
    total = len(frame)
    fields = []

    for label in frame.columns:
        series = frame[label]
        present = series.dropna()
        present = present[present.astype(str).str.strip() != ""]

        fields.append(
            {
                "name": str(label),
                "kind": field_kind(series),
                "missing": int(total - len(present)),
                "unique": int(present.nunique()),
                "sample": [str(value) for value in present.head(3).tolist()],
            }
        )

    return fields


def _categories(series: pd.Series, warnings: list[str], name: str) -> pd.Series:
    """Text categories. Numbers with many distinct values are grouped into ten ranges."""
    numbers = pd.to_numeric(series, errors="coerce")

    if numbers.notna().mean() > 0.9 and numbers.nunique() > 20:
        return pd.cut(numbers, bins=10).astype(str)

    text = series.astype(str)
    counts = text.value_counts()

    if len(counts) > MAX_CATEGORIES:
        keep = counts.index[:MAX_CATEGORIES]
        text = text.where(text.isin(keep), "Other")
        warnings.append(
            f"{name} has {len(counts):,} categories. The {MAX_CATEGORIES} most common are shown; the rest are grouped as Other."
        )

    return text


def _groups(frame: pd.DataFrame, group) -> pd.Series:
    if group is None:
        return pd.Series("All", index=frame.index)

    return frame[group].astype(str)


def _drop_blank(data: pd.DataFrame, column: str, warnings: list[str], name: str) -> pd.DataFrame:
    before = len(data)
    data = data.dropna(subset=[column])

    if len(data) < before:
        warnings.append(f"{before - len(data):,} row(s) with no value in {name} were left out.")

    return data


def _describe(label: str, values: pd.Series) -> dict:
    numbers = pd.to_numeric(values, errors="coerce").dropna()
    row: dict = {"variable": label, "count": int(len(numbers))}

    if numbers.empty:
        return row

    row.update(
        {
            "mean": _round(numbers.mean()),
            "median": _round(numbers.median()),
            "std": _round(numbers.std()) if len(numbers) > 1 else None,
            "min": _round(numbers.min()),
            "q1": _round(numbers.quantile(0.25)),
            "q3": _round(numbers.quantile(0.75)),
            "max": _round(numbers.max()),
        }
    )
    return row


# ---------------------------------------------------------- row and column choices

def select_rows(frame: pd.DataFrame, spec: dict) -> pd.DataFrame:
    """The columns, row range and filters the user chose. Applied before the chart is built."""
    result = frame

    columns = [str(name) for name in spec.get("columns") or []]

    if columns:
        needed = set(columns) | {str(spec[key]) for key in ("x", "y", "colour", "size") if spec.get(key)}
        result = result[[label for label in result.columns if str(label) in needed]]

    start = spec.get("row_start")
    end = spec.get("row_end")

    if start or end:
        low = int(start or 1)
        high = int(end or len(result))

        if low < 1 or high < low:
            raise ValueError("The row range must start at 1 or more, and the end row must not be before the start row.")

        result = result.iloc[low - 1:high]

    for item in spec.get("filters") or []:
        label = _column(result, item.get("column", ""))
        op = item.get("op", "=")
        value = str(item.get("value", "")).strip()

        if op not in FILTER_OPS:
            raise ValueError(f"Unknown filter: {op}")

        if op == "contains":
            mask = result[label].astype(str).str.contains(value, case=False, regex=False, na=False)
        else:
            numbers = pd.to_numeric(result[label], errors="coerce")

            try:
                target = float(value)
                left = numbers
            except ValueError:
                target = value
                left = result[label].astype(str)

            mask = {
                "=": left == target,
                "!=": left != target,
                ">": left > target,
                "<": left < target,
                ">=": left >= target,
                "<=": left <= target,
            }[op]

        result = result[mask.fillna(False).astype(bool)]

    if result.empty:
        raise ValueError("No rows match these settings. Change the row range or the filters.")

    return result


# ------------------------------------------------------------------ charts

def _histogram(frame, x, y, colour, size, how, spec, warnings):
    if x is None or field_kind(frame[x]) != "numeric":
        raise ValueError("A histogram needs an X axis of numbers.")

    data = pd.DataFrame({"v": _numeric(frame, x), "g": _groups(frame, colour)})
    data = _drop_blank(data, "v", warnings, x)

    bins = int(spec["bins"]) if spec.get("bins") else None
    extra = {"nbinsx": bins} if bins else {}

    fig = go.Figure()
    stats = []

    for name, part in data.groupby("g"):
        fig.add_histogram(x=part["v"], name=str(name), opacity=0.75, **extra)
        stats.append(_describe(f"{x} ({name})" if colour else x, part["v"]))

    fig.update_layout(barmode="overlay")
    return fig, stats, {"x": x, "y": "Count"}


def _box(frame, x, y, colour, size, how, spec, warnings):
    if y is None or field_kind(frame[y]) != "numeric":
        raise ValueError("A box plot needs a Y axis of numbers.")

    groups = _categories(frame[x], warnings, x) if x else pd.Series("All", index=frame.index)
    data = pd.DataFrame({"v": _numeric(frame, y), "g": groups})
    data = _drop_blank(data, "v", warnings, y)

    fig = go.Figure()
    stats = []

    for name, part in data.groupby("g"):
        fig.add_box(y=part["v"], name=str(name), boxpoints="outliers")
        stats.append(_describe(f"{y} ({name})" if x else y, part["v"]))

    return fig, stats, {"x": x or "", "y": y}


def _scatter(frame, x, y, colour, size, how, spec, warnings):
    if x is None or y is None or field_kind(frame[x]) != "numeric" or field_kind(frame[y]) != "numeric":
        raise ValueError("A scatter plot needs numbers on both the X and Y axes.")

    data = pd.DataFrame({"x": _numeric(frame, x), "y": _numeric(frame, y)})

    if size:
        if field_kind(frame[size]) != "numeric":
            raise ValueError("Size needs a column of numbers.")
        data["s"] = _numeric(frame, size)

    data = data.dropna(subset=["x", "y"])

    if len(data) > MAX_POINTS:
        data = data.sample(MAX_POINTS, random_state=0)
        warnings.append(f"Showing a random sample of {MAX_POINTS:,} points so the chart stays responsive.")

    sizes = pd.Series(9.0, index=data.index)

    if size and "s" in data and data["s"].notna().any():
        s = data["s"].fillna(data["s"].median())
        span = s.max() - s.min()
        sizes = 6 + 22 * (s - s.min()) / span if span else pd.Series(10.0, index=data.index)

    fig = go.Figure()
    stats = [_describe(x, data["x"]), _describe(y, data["y"])]

    if colour and field_kind(frame[colour]) == "numeric":
        numbers = _numeric(frame, colour).loc[data.index]
        fig.add_scatter(
            x=data["x"],
            y=data["y"],
            mode="markers",
            name=colour,
            marker=dict(
                size=sizes.tolist(),
                color=numbers.tolist(),
                colorscale="Viridis",
                showscale=True,
                colorbar=dict(title=colour),
                opacity=0.85,
            ),
        )
    elif colour:
        data["c"] = frame.loc[data.index, colour].astype(str)

        for name, part in data.groupby("c"):
            fig.add_scatter(
                x=part["x"],
                y=part["y"],
                mode="markers",
                name=str(name),
                marker=dict(size=sizes.loc[part.index].tolist(), opacity=0.8),
            )
    else:
        fig.add_scatter(
            x=data["x"],
            y=data["y"],
            mode="markers",
            name="Points",
            marker=dict(size=sizes.tolist(), opacity=0.8),
        )

    return fig, stats, {"x": x, "y": y}


def _line(frame, x, y, colour, size, how, spec, warnings):
    if x is None or y is None or field_kind(frame[y]) != "numeric":
        raise ValueError("A line chart needs an X axis and a Y axis of numbers.")

    kind = field_kind(frame[x])

    if kind == "datetime":
        xs = pd.to_datetime(frame[x], errors="coerce")
    elif kind == "numeric":
        xs = _numeric(frame, x)
    else:
        xs = frame[x].astype(str)

    data = pd.DataFrame({"x": xs, "y": _numeric(frame, y), "g": _groups(frame, colour)})
    data = data.dropna(subset=["x", "y"])

    grouped = data.groupby(["g", "x"])["y"].agg(how).reset_index().sort_values("x")

    fig = go.Figure()
    stats = []

    for name, part in grouped.groupby("g"):
        fig.add_scatter(x=part["x"], y=part["y"], mode="lines+markers", name=str(name))
        stats.append(_describe(f"{y} ({name})" if colour else y, part["y"]))

    return fig, stats, {"x": x, "y": f"{how} of {y}"}


def _bar(frame, x, y, colour, size, how, spec, warnings):
    if x is None:
        raise ValueError("A bar chart needs an X axis (the categories).")

    if y is None or field_kind(frame[y]) != "numeric":
        raise ValueError("A bar chart needs a Y axis of numbers.")

    data = pd.DataFrame(
        {"x": _categories(frame[x], warnings, x), "y": _numeric(frame, y), "g": _groups(frame, colour)}
    )
    data = _drop_blank(data, "y", warnings, y)

    totals = data.groupby("x")["y"].agg(how).sort_values(ascending=False)

    fig = go.Figure()
    stats = []

    for name, part in data.groupby("g"):
        values = part.groupby("x")["y"].agg(how).reindex(totals.index)
        fig.add_bar(x=[str(category) for category in totals.index], y=values.tolist(), name=str(name))
        stats.append(_describe(f"{y} ({name})" if colour else y, part["y"]))

    fig.update_layout(barmode="group")
    return fig, stats, {"x": x, "y": f"{how} of {y}"}


def _heatmap(frame, x, y, colour, size, how, spec, warnings):
    if x is None or y is None or colour is None or field_kind(frame[colour]) != "numeric":
        raise ValueError("A heatmap needs categories on the X and Y axes, and numbers for Colour.")

    data = pd.DataFrame(
        {
            "x": _categories(frame[x], warnings, x),
            "y": _categories(frame[y], warnings, y),
            "v": _numeric(frame, colour),
        }
    )
    data = _drop_blank(data, "v", warnings, colour)

    if data.empty:
        raise ValueError("There are no numbers to draw.")

    table = data.groupby(["y", "x"])["v"].agg(how).unstack("x")

    fig = go.Figure(
        go.Heatmap(
            z=table.values.tolist(),
            x=[str(column) for column in table.columns],
            y=[str(row) for row in table.index],
            colorscale="Viridis",
            colorbar=dict(title=f"{how} of {colour}"),
        )
    )

    return fig, [_describe(colour, data["v"])], {"x": x, "y": y}


def _trendline(frame, fig, x, y, warnings, stats):
    """A least-squares line through the points, with its slope, intercept and R-squared."""
    pair = pd.DataFrame({"x": _numeric(frame, x), "y": _numeric(frame, y)}).dropna()

    if len(pair) < 3 or pair["x"].nunique() < 2:
        warnings.append("A trendline needs at least three points with different X values.")
        return

    slope, intercept = np.polyfit(pair["x"], pair["y"], 1)
    predicted = slope * pair["x"] + intercept
    ss_res = float(((pair["y"] - predicted) ** 2).sum())
    ss_tot = float(((pair["y"] - pair["y"].mean()) ** 2).sum())
    r_squared = 1 - ss_res / ss_tot if ss_tot else float("nan")

    x_range = [float(pair["x"].min()), float(pair["x"].max())]
    fig.add_scatter(
        x=x_range,
        y=[slope * value + intercept for value in x_range],
        mode="lines",
        name=f"Trendline (R² = {r_squared:.3f})",
        line=dict(dash="dash"),
    )

    stats.append(
        {
            "variable": "Trendline",
            "slope": _round(slope),
            "intercept": _round(intercept),
            "r_squared": _round(r_squared),
        }
    )


BUILDERS = {
    "histogram": _histogram,
    "box": _box,
    "scatter": _scatter,
    "line": _line,
    "bar": _bar,
    "heatmap": _heatmap,
}


def _build_chart_base(frame: pd.DataFrame, spec: dict) -> dict:
    if spec.get("chart") in {"animated_scatter", "animated_3d", "animated_surface"}:
        try:
            from .chart_builder4d import build_four_d
        except ImportError:
            from chart_builder4d import build_four_d

        return build_four_d(frame, spec)

    if spec.get("chart") in {"scatter3d", "surface", "mesh", "contour"}:
        try:
            from .chart_builder3d import build_three_d
        except ImportError:
            from chart_builder3d import build_three_d

        return build_three_d(frame, spec)

    chart = spec.get("chart")

    if chart not in BUILDERS:
        raise ValueError("Choose a chart type: histogram, box, scatter, line, bar or heatmap.")

    how = spec.get("aggregate") or "mean"

    if how not in AGGREGATES:
        raise ValueError("Choose mean, median, sum, count, min or max.")

    rows_total = len(frame)
    frame = select_rows(frame, spec)

    x = _label(frame, spec.get("x"))
    y = _label(frame, spec.get("y"))
    colour = _label(frame, spec.get("colour"))
    size = _label(frame, spec.get("size"))

    warnings: list[str] = []
    fig, stats, axis = BUILDERS[chart](frame, x, y, colour, size, how, spec, warnings)

    if chart == "scatter" and spec.get("trendline") and x and y:
        _trendline(frame, fig, x, y, warnings, stats)

    layout = {
        "template": "plotly_dark" if spec.get("theme") == "dark" else "plotly_white",
        "paper_bgcolor": "rgba(0,0,0,0)",
        "plot_bgcolor": "rgba(0,0,0,0)",
        "height": 540,
        "margin": dict(l=60, r=30, t=40, b=60),
        "legend_title_text": colour or "",
    }

    if axis.get("x"):
        layout["xaxis_title"] = axis["x"]
    if axis.get("y"):
        layout["yaxis_title"] = axis["y"]

    fig.update_layout(**layout)

    return {
        "figure": json.loads(fig.to_json()),
        "stats": stats[:MAX_STAT_ROWS],
        "warnings": warnings,
        "rows_used": len(frame),
        "rows_total": rows_total,
    }


# ------------------------------------------------------------ point labels

POINT_TRACE_TYPES = {"scatter", "scatter3d"}


def _point_key(values) -> tuple:
    return tuple(round(float(value), 6) for value in values)


def _as_list(value) -> list:
    """Plotly can store numbers as encoded binary ({'dtype', 'bdata'}); this turns either form into a list."""
    if value is None:
        return []

    if isinstance(value, dict) and "bdata" in value:
        import base64

        array = np.frombuffer(base64.b64decode(value["bdata"]), dtype=value.get("dtype", "f8"))
        return array.tolist()

    return list(value)


def _label_traces(figure: dict, lookup2: dict, lookup3: dict) -> None:
    traces = list(figure.get("data", []))

    for frame_item in figure.get("frames", []) or []:
        traces.extend(frame_item.get("data", []))

    for trace in traces:
        if trace.get("type") not in POINT_TRACE_TYPES:
            continue

        xs = _as_list(trace.get("x"))
        ys = _as_list(trace.get("y"))
        zs = _as_list(trace.get("z"))

        if not xs or not ys:
            continue

        three_d = trace.get("type") == "scatter3d" and len(zs) == len(xs)
        texts = []

        for index in range(len(xs)):
            if three_d:
                texts.append(lookup3.get(_point_key((xs[index], ys[index], zs[index])), ""))
            else:
                texts.append(lookup2.get(_point_key((xs[index], ys[index])), ""))

        trace["text"] = texts
        trace["mode"] = "markers+text"
        trace["textposition"] = "top center"
        trace["textfont"] = {"size": 9}


def add_point_labels(frame: pd.DataFrame, spec: dict, built: dict, column: str) -> dict:
    """
    Names each point with the chosen column. The lookup reads the full table and matches points by
    their coordinates, so the row selection cannot remove the labels.
    """
    if column not in frame.columns:
        raise ValueError(f'"{column}" is not a column in this data.')

    x_name = spec.get("x")
    y_name = spec.get("y")
    z_name = spec.get("z")

    if not x_name or not y_name or x_name not in frame.columns or y_name not in frame.columns:
        built.setdefault("warnings", []).append("Point labels need the X and Y axes to be set.")
        return built

    x_values = _numeric(frame, x_name).tolist()
    y_values = _numeric(frame, y_name).tolist()
    has_z = bool(z_name) and z_name in frame.columns
    z_values = _numeric(frame, z_name).tolist() if has_z else None
    names = frame[column].tolist()

    collected2: dict = {}
    collected3: dict = {}

    for index, raw_name in enumerate(names):
        label = "" if pd.isna(raw_name) else str(raw_name).strip()

        if label in ("", "nan", "None"):
            continue

        x, y = x_values[index], y_values[index]

        if pd.isna(x) or pd.isna(y):
            continue

        collected2.setdefault(_point_key((x, y)), []).append(label)

        if has_z and not pd.isna(z_values[index]):
            collected3.setdefault(_point_key((x, y, z_values[index])), []).append(label)

    lookup2 = {key: ", ".join(dict.fromkeys(items)) for key, items in collected2.items()}
    lookup3 = {key: ", ".join(dict.fromkeys(items)) for key, items in collected3.items()}

    figure = built.get("figure", {})
    _label_traces(figure, lookup2, lookup3)
    built["figure"] = figure

    labelled = sum(
        1
        for trace in figure.get("data", [])
        for text in (trace.get("text") or [])
        if str(text).strip()
    )

    if labelled == 0:
        built.setdefault("warnings", []).append(
            f'No points matched the label column "{column}". Its values were found, but none matched a point by coordinates.'
        )
    else:
        built.setdefault("warnings", []).append(f"{labelled} points are labelled with {column}.")

    return built


def build_chart(frame: pd.DataFrame, spec: dict) -> dict:
    """Builds the chart, then names its points with the chosen column, such as a borehole ID."""
    built = _build_chart_base(frame, spec)
    column = spec.get("point_label")

    if column:
        try:
            built = add_point_labels(frame, spec, built, column)
        except Exception as error:
            import traceback
            last = traceback.extract_tb(error.__traceback__)[-1]
            built.setdefault("warnings", []).append(
                f"Point labels could not be added ({type(error).__name__}: {error}) "
                f"at line {last.lineno} in {last.name}"
            )

    return built
