"""
Phase 2: 3D scatter, 3D surface, 3D mesh, 2D contour, colour scales and camera presets.
Python does the gridding and triangulation. The browser draws the returned figure, and
Plotly provides the camera controls (drag to rotate, scroll to zoom).
"""

from __future__ import annotations

import json

import numpy as np
import pandas as pd
import plotly.graph_objects as go
from scipy.interpolate import griddata
from scipy.spatial import Delaunay

try:
    from .chart_builder import MAX_POINTS, _describe, _label, _numeric, field_kind, select_rows
except ImportError:
    from chart_builder import MAX_POINTS, _describe, _label, _numeric, field_kind, select_rows

THREE_D_CHARTS = {"scatter3d", "surface", "mesh", "contour"}
GRID_LIMIT = 80

COLOUR_SCALES = {
    "Viridis", "Plasma", "Cividis", "Inferno", "Magma", "Turbo",
    "RdBu", "Earth", "Blues", "Greens", "Jet", "Hot",
}

CAMERAS = {
    "isometric": dict(x=1.6, y=1.6, z=1.0),
    "top": dict(x=0.0, y=0.0, z=2.4),
    "front": dict(x=0.0, y=-2.4, z=0.4),
    "side": dict(x=2.4, y=0.0, z=0.4),
}


def colour_scale_name(spec: dict) -> str:
    name = spec.get("colourscale") or "Viridis"

    if name not in COLOUR_SCALES:
        raise ValueError("Choose a colour scale from the list.")

    return name


def xyz_data(frame: pd.DataFrame, spec: dict):
    """The X, Y and Z columns as numbers, with rows that have a blank in any of them removed."""
    x = _label(frame, spec.get("x"))
    y = _label(frame, spec.get("y"))
    z = _label(frame, spec.get("z"))

    if x is None or y is None or z is None:
        raise ValueError("Choose the X, Y and Z axes.")

    for label in (x, y, z):
        if field_kind(frame[label]) != "numeric":
            raise ValueError(f'"{label}" must be a column of numbers.')

    data = pd.DataFrame(
        {"x": _numeric(frame, x), "y": _numeric(frame, y), "z": _numeric(frame, z)}
    ).dropna()

    if len(data) < 3:
        raise ValueError("At least three rows with numbers in X, Y and Z are needed.")

    return data, x, y, z


def _grid(data: pd.DataFrame):
    """Interpolates scattered points onto a regular grid, so a surface or contour can be drawn."""
    nx = min(GRID_LIMIT, max(10, int(data["x"].nunique())))
    ny = min(GRID_LIMIT, max(10, int(data["y"].nunique())))

    xs = np.linspace(data["x"].min(), data["x"].max(), nx)
    ys = np.linspace(data["y"].min(), data["y"].max(), ny)
    grid_x, grid_y = np.meshgrid(xs, ys)
    points = (data["x"].to_numpy(), data["y"].to_numpy())
    values_z = data["z"].to_numpy()

    try:
        values = griddata(points, values_z, (grid_x, grid_y), method="linear")
    except Exception:
        values = np.full(grid_x.shape, np.nan)

    nearest = griddata(points, values_z, (grid_x, grid_y), method="nearest")
    values = np.where(np.isnan(values), nearest, values)

    return xs, ys, values


def _figure(chart, data, colour_values, colour_title, scale, zname, warnings):
    fig = go.Figure()

    if chart == "scatter3d":
        if len(data) > MAX_POINTS:
            data = data.sample(MAX_POINTS, random_state=0)
            warnings.append(f"Showing a random sample of {MAX_POINTS:,} points so the chart stays responsive.")

        marker = dict(size=4, opacity=0.85)

        if colour_values is not None:
            marker.update(
                color=colour_values.loc[data.index].tolist(),
                colorscale=scale,
                showscale=True,
                colorbar=dict(title=colour_title),
            )

        fig.add_scatter3d(x=data["x"], y=data["y"], z=data["z"], mode="markers", marker=marker, name="Points")

    elif chart == "surface":
        xs, ys, values = _grid(data)
        fig.add_surface(x=xs, y=ys, z=values, colorscale=scale, colorbar=dict(title=zname), opacity=0.95)

    elif chart == "mesh":
        triangles = Delaunay(np.column_stack([data["x"], data["y"]])).simplices
        fig.add_mesh3d(
            x=data["x"],
            y=data["y"],
            z=data["z"],
            i=triangles[:, 0],
            j=triangles[:, 1],
            k=triangles[:, 2],
            intensity=data["z"],
            colorscale=scale,
            colorbar=dict(title=zname),
            opacity=0.92,
        )

    elif chart == "contour":
        xs, ys, values = _grid(data)
        fig.add_contour(
            x=xs,
            y=ys,
            z=values,
            colorscale=scale,
            colorbar=dict(title=zname),
            contours=dict(coloring="heatmap", showlabels=True),
        )

    return fig


def build_three_d(frame: pd.DataFrame, spec: dict) -> dict:
    chart = spec.get("chart")
    rows_total = len(frame)
    frame = select_rows(frame, spec)
    data, x, y, z = xyz_data(frame, spec)

    scale = colour_scale_name(spec)
    warnings: list[str] = []

    colour = _label(frame, spec.get("colour"))
    colour_values = None
    colour_title = ""

    if colour is not None and field_kind(frame[colour]) == "numeric":
        colour_values = _numeric(frame, colour).reindex(data.index)
        colour_title = str(colour)

    camera_name = spec.get("camera") or "isometric"

    if camera_name not in CAMERAS:
        raise ValueError("Choose a camera: isometric, top, front or side.")

    fig = _figure(chart, data, colour_values, colour_title, scale, str(z), warnings)

    layout = {
        "template": "plotly_dark" if spec.get("theme") == "dark" else "plotly_white",
        "paper_bgcolor": "rgba(0,0,0,0)",
        "plot_bgcolor": "rgba(0,0,0,0)",
        "height": 620,
        "margin": dict(l=10, r=10, t=40, b=10),
    }

    if chart == "contour":
        layout.update(xaxis_title=str(x), yaxis_title=str(y))
    else:
        layout["scene"] = dict(
            xaxis=dict(title=str(x)),
            yaxis=dict(title=str(y)),
            zaxis=dict(title=str(z)),
            camera=dict(eye=CAMERAS[camera_name]),
            bgcolor="rgba(0,0,0,0)",
        )

    fig.update_layout(**layout)

    return {
        "figure": json.loads(fig.to_json()),
        "stats": [_describe(str(x), data["x"]), _describe(str(y), data["y"]), _describe(str(z), data["z"])],
        "warnings": warnings,
        "rows_used": int(len(data)),
        "rows_total": int(rows_total),
    }