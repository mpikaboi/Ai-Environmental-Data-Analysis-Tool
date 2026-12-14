"""
Phase 3: time-based (4D) charts. Each time step becomes an animation frame. Plotly provides the
Play and Pause buttons and the timeline slider. Python builds the frames, fixes the axis and
colour ranges so the motion is comparable, and summarises each step.
"""

from __future__ import annotations

import json

import numpy as np
import pandas as pd
import plotly.graph_objects as go
from scipy.interpolate import griddata

try:
    from .chart_builder import MAX_STAT_ROWS, _label, _numeric, _round, field_kind, select_rows
    from .chart_builder3d import CAMERAS, colour_scale_name
except ImportError:
    from chart_builder import MAX_STAT_ROWS, _label, _numeric, _round, field_kind, select_rows
    from chart_builder3d import CAMERAS, colour_scale_name

FOUR_D_CHARTS = {"animated_scatter", "animated_3d", "animated_surface"}
MAX_FRAMES = 120
DEFAULT_FRAMES = 60
MAX_FRAME_POINTS = 1500
SURFACE_GRID = 30
EPOCH = pd.Timestamp("1970-01-01")


def _time_axis(frame: pd.DataFrame, label):
    """The time values as numbers (for ordering), and a function that turns a value into a label."""
    kind = field_kind(frame[label])

    if kind == "datetime":
        stamp = pd.to_datetime(frame[label], errors="coerce")
        key = (stamp - EPOCH).dt.total_seconds()
        valid = stamp.dropna()
        midnight = len(valid) > 0 and bool((valid == valid.dt.normalize()).all())
        fmt = "%Y-%m-%d" if midnight else "%Y-%m-%d %H:%M"

        def label_of(value: float) -> str:
            return (EPOCH + pd.Timedelta(seconds=float(value))).strftime(fmt)

        return key, label_of

    if kind == "numeric":
        key = _numeric(frame, label)

        def label_of_number(value: float) -> str:
            return f"{float(value):g}"

        return key, label_of_number

    raise ValueError("The time axis needs dates or numbers.")


def _assign_steps(key: pd.Series, count: int):
    """
    Gives each row a time step. If there are no more distinct times than steps, each distinct time
    is its own step. Otherwise the time range is split into equal intervals.
    Returns the step number for each row, the value of each step, and whether times were grouped.
    """
    unique = np.sort(key.unique())

    if len(unique) <= count:
        mapping = {value: index for index, value in enumerate(unique)}
        return key.map(mapping).astype(int), unique, False

    edges = np.linspace(unique[0], unique[-1], count + 1)
    index = np.clip(np.searchsorted(edges, key.to_numpy(), side="right") - 1, 0, count - 1)
    centres = (edges[:-1] + edges[1:]) / 2
    return pd.Series(index, index=key.index).astype(int), centres, True


def _interpolate(part: pd.DataFrame, grid_x: np.ndarray, grid_y: np.ndarray) -> np.ndarray:
    points = (part["x"].to_numpy(), part["y"].to_numpy())
    values = part["z"].to_numpy()

    try:
        linear = griddata(points, values, (grid_x, grid_y), method="linear")
    except Exception:
        linear = np.full(grid_x.shape, np.nan)

    nearest = griddata(points, values, (grid_x, grid_y), method="nearest")
    return np.where(np.isnan(linear), nearest, linear)


def build_four_d(frame: pd.DataFrame, spec: dict) -> dict:
    chart = spec.get("chart")
    rows_total = len(frame)
    frame = select_rows(frame, spec)

    time_label = _label(frame, spec.get("time"))
    x = _label(frame, spec.get("x"))
    y = _label(frame, spec.get("y"))
    z = None if chart == "animated_scatter" else _label(frame, spec.get("z"))
    colour = _label(frame, spec.get("colour"))

    if time_label is None:
        raise ValueError("Choose the time column (dates or numbers) to animate over.")

    if x is None or y is None:
        raise ValueError("Choose the X and Y axes.")

    if chart != "animated_scatter" and z is None:
        raise ValueError("Choose the Z axis for a 3D animation.")

    for label in [x, y] + ([z] if z is not None else []):
        if field_kind(frame[label]) != "numeric":
            raise ValueError(f'"{label}" must be a column of numbers.')

    camera_name = spec.get("camera") or "isometric"

    if camera_name not in CAMERAS:
        raise ValueError("Choose a camera: isometric, top, front or side.")

    time_key, label_of = _time_axis(frame, time_label)
    colour_numeric = colour is not None and field_kind(frame[colour]) == "numeric"

    data = pd.DataFrame({"t": time_key, "x": _numeric(frame, x), "y": _numeric(frame, y)})
    needed = ["t", "x", "y"]

    if z is not None:
        data["z"] = _numeric(frame, z)
        needed.append("z")

    if colour_numeric:
        data["c"] = _numeric(frame, colour)

    data = data.dropna(subset=needed)

    if data.empty:
        raise ValueError("No rows have a time and numbers for the axes.")

    count = min(MAX_FRAMES, max(2, int(spec.get("frames") or DEFAULT_FRAMES)))
    step, steps, grouped = _assign_steps(data["t"], count)
    data["step"] = step

    spans = {"x": (float(data["x"].min()), float(data["x"].max())), "y": (float(data["y"].min()), float(data["y"].max()))}

    if z is not None:
        spans["z"] = (float(data["z"].min()), float(data["z"].max()))

    # The colour range is the same in every frame. A surface is coloured by its Z values.
    if chart == "animated_surface" or not colour_numeric:
        value_column = "z" if z is not None else None
        value_title = str(z) if z is not None else ""
    else:
        value_column = "c"
        value_title = str(colour)

    if value_column:
        cmin, cmax = float(data[value_column].min()), float(data[value_column].max())
    else:
        cmin = cmax = None

    scale = colour_scale_name(spec)
    warnings: list[str] = []
    frames: list[go.Frame] = []
    stats: list[dict] = []
    seen_names: dict[str, int] = {}
    sampled = False

    surface_x = surface_y = grid_x = grid_y = None

    if chart == "animated_surface":
        surface_x = np.linspace(*spans["x"], SURFACE_GRID)
        surface_y = np.linspace(*spans["y"], SURFACE_GRID)
        grid_x, grid_y = np.meshgrid(surface_x, surface_y)

    for index, value in enumerate(steps):
        part = data[data["step"] == index]

        if part.empty:
            continue

        label = label_of(value)
        summary = part[value_column] if value_column else None

        if chart == "animated_surface":
            if len(part) < 3:
                warnings.append(f"{label} was skipped: a surface needs at least three points.")
                continue

            trace = go.Surface(
                x=surface_x,
                y=surface_y,
                z=_interpolate(part, grid_x, grid_y),
                cmin=cmin,
                cmax=cmax,
                colorscale=scale,
                colorbar=dict(title=value_title),
                opacity=0.95,
            )
        else:
            if len(part) > MAX_FRAME_POINTS:
                part = part.sample(MAX_FRAME_POINTS, random_state=0)
                sampled = True

            marker = dict(size=9 if chart == "animated_scatter" else 6, opacity=0.85)

            if value_column:
                marker.update(
                    color=part[value_column].tolist(),
                    colorscale=scale,
                    cmin=cmin,
                    cmax=cmax,
                    showscale=True,
                    colorbar=dict(title=value_title),
                )

            if chart == "animated_scatter":
                trace = go.Scatter(x=part["x"], y=part["y"], mode="markers", marker=marker)
            else:
                trace = go.Scatter3d(x=part["x"], y=part["y"], z=part["z"], mode="markers", marker=marker)

        seen = seen_names.get(label, 0) + 1
        seen_names[label] = seen
        frame_name = label if seen == 1 else f"{label} ({seen})"

        frames.append(go.Frame(data=[trace], name=frame_name))
        stats.append(
            {
                "time": frame_name,
                "points": int(len(part)) if not sampled else int(len(part)),
                "mean": _round(summary.mean()) if summary is not None and len(summary) else None,
            }
        )

    if not frames:
        raise ValueError("No time steps could be drawn. Check the time column and the axes.")

    if grouped:
        warnings.append(f"The time range is grouped into {count} steps, so each step covers several times.")

    if sampled:
        warnings.append(f"Each step shows at most {MAX_FRAME_POINTS:,} points so the animation stays responsive.")

    dark = spec.get("theme") == "dark"
    names = [frame.name for frame in frames]

    updatemenus = [
        dict(
            type="buttons",
            showactive=False,
            direction="left",
            x=0.0,
            y=1.14,
            xanchor="left",
            yanchor="top",
            buttons=[
                dict(
                    label="▶ Play",
                    method="animate",
                    args=[None, dict(frame=dict(duration=500, redraw=True), fromcurrent=True, transition=dict(duration=0))],
                ),
                dict(
                    label="❚❚ Pause",
                    method="animate",
                    args=[[None], dict(frame=dict(duration=0, redraw=False), mode="immediate", transition=dict(duration=0))],
                ),
            ],
        )
    ]

    sliders = [
        dict(
            active=0,
            x=0.08,
            len=0.9,
            y=0,
            pad=dict(t=40),
            currentvalue=dict(prefix=f"{time_label}: ", visible=True),
            steps=[
                dict(
                    label=name,
                    method="animate",
                    args=[[name], dict(mode="immediate", frame=dict(duration=300, redraw=True), transition=dict(duration=0))],
                )
                for name in names
            ],
        )
    ]

    layout = {
        "template": "plotly_dark" if dark else "plotly_white",
        "paper_bgcolor": "rgba(0,0,0,0)",
        "plot_bgcolor": "rgba(0,0,0,0)",
        "height": 640,
        "margin": dict(l=10, r=10, t=70, b=10),
        "updatemenus": updatemenus,
        "sliders": sliders,
    }

    if z is None:
        layout["xaxis"] = dict(title=str(x), range=list(spans["x"]))
        layout["yaxis"] = dict(title=str(y), range=list(spans["y"]))
    else:
        layout["scene"] = dict(
            xaxis=dict(title=str(x), range=list(spans["x"])),
            yaxis=dict(title=str(y), range=list(spans["y"])),
            zaxis=dict(title=str(z), range=list(spans["z"])),
            camera=dict(eye=CAMERAS[camera_name]),
            bgcolor="rgba(0,0,0,0)",
        )

    fig = go.Figure(data=frames[0].data, frames=frames)
    fig.update_layout(**layout)

    return {
        "figure": json.loads(fig.to_json()),
        "stats": stats[:MAX_STAT_ROWS],
        "warnings": warnings,
        "rows_used": int(len(data)),
        "rows_total": int(rows_total),
        "frames": len(frames),
    }