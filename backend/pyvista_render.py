"""
Phase 2: PyVista scientific rendering. Renders the points (or a surface through them) off-screen
and returns a PNG for the Analytics Studio. Install once: pip install pyvista
"""

from __future__ import annotations

import base64
import os
import tempfile

import numpy as np
import pandas as pd

try:
    from .chart_builder import _label, _numeric, field_kind, select_rows
    from .chart_builder3d import colour_scale_name, xyz_data
except ImportError:
    from chart_builder import _label, _numeric, field_kind, select_rows
    from chart_builder3d import colour_scale_name, xyz_data

MAX_RENDER_POINTS = 60_000

MATPLOTLIB_CMAP = {
    "Viridis": "viridis",
    "Plasma": "plasma",
    "Cividis": "cividis",
    "Inferno": "inferno",
    "Magma": "magma",
    "Turbo": "turbo",
    "RdBu": "RdBu",
    "Earth": "gist_earth",
    "Blues": "Blues",
    "Greens": "Greens",
    "Jet": "jet",
    "Hot": "hot",
}


def _pyvista():
    try:
        import pyvista as pv
    except ImportError as error:
        raise ValueError("PyVista is not installed. In the backend folder run: pip install pyvista") from error

    return pv


def render_png(frame: pd.DataFrame, spec: dict) -> dict:
    pv = _pyvista()
    cmap = MATPLOTLIB_CMAP[colour_scale_name(spec)]

    frame = select_rows(frame, spec)
    data, x, y, z = xyz_data(frame, spec)

    if len(data) > MAX_RENDER_POINTS:
        data = data.sample(MAX_RENDER_POINTS, random_state=0)

    cloud = pv.PolyData(np.column_stack([data["x"], data["y"], data["z"]]))

    colour = _label(frame, spec.get("colour"))

    if colour is not None and field_kind(frame[colour]) == "numeric":
        cloud["value"] = _numeric(frame, colour).reindex(data.index).to_numpy()
        bar_title = str(colour)
    else:
        cloud["value"] = data["z"].to_numpy()
        bar_title = str(z)

    mode = spec.get("render_mode") or "points"
    dark = spec.get("theme") == "dark"

    plotter = pv.Plotter(off_screen=True, window_size=[1100, 760])
    plotter.set_background("#0f1d24" if dark else "white")

    if mode == "surface":
        surface = cloud.delaunay_2d()
        plotter.add_mesh(
            surface,
            scalars="value",
            cmap=cmap,
            smooth_shading=True,
            show_scalar_bar=True,
            scalar_bar_args={"title": bar_title},
        )
    else:
        plotter.add_mesh(
            cloud,
            scalars="value",
            cmap=cmap,
            render_points_as_spheres=True,
            point_size=9,
            show_scalar_bar=True,
            scalar_bar_args={"title": bar_title},
        )

    plotter.show_bounds(
        xtitle=str(x),
        ytitle=str(y),
        ztitle=str(z),
        color="white" if dark else "black",
    )
    plotter.add_axes()

    views = {
        "isometric": plotter.view_isometric,
        "top": plotter.view_xy,
        "front": plotter.view_xz,
        "side": plotter.view_yz,
    }
    camera = spec.get("camera") or "isometric"

    if camera not in views:
        raise ValueError("Choose a camera: isometric, top, front or side.")

    views[camera]()

    with tempfile.TemporaryDirectory() as folder:
        path = os.path.join(folder, "render.png")
        plotter.screenshot(path)
        plotter.close()

        with open(path, "rb") as handle:
            encoded = base64.b64encode(handle.read()).decode("ascii")

    return {"png": encoded, "points": int(len(data)), "mode": mode}