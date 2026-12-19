"""
Scientific render (Phase 2). Uses PyVista when it can load on this computer. If PyVista is
blocked or fails (for example by a Windows Application Control policy, or no display is
available), the same data is drawn with matplotlib instead. The response says which renderer
was used, and why if PyVista could not be used.
"""

from __future__ import annotations

import base64
import io
import os
import tempfile

import matplotlib

matplotlib.use("Agg")

import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402

try:
    from .chart_builder import _label, _numeric, field_kind, select_rows
    from .chart_builder3d import colour_scale_name, gridding_options, interpolate_grid, xyz_data
except ImportError:
    from chart_builder import _label, _numeric, field_kind, select_rows
    from chart_builder3d import colour_scale_name, gridding_options, interpolate_grid, xyz_data

MAX_PYVISTA_POINTS = 60_000
MAX_MATPLOTLIB_POINTS = 20_000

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

# Elevation and azimuth, in degrees, for the matplotlib renderer.
CAMERA_VIEWS = {
    "isometric": (30, -60),
    "top": (90, -90),
    "front": (0, -90),
    "side": (0, 0),
}


def _prepare(frame, spec: dict) -> dict:
    """The choices shared by both renderers: the points, the colour values and the view."""
    frame = select_rows(frame, spec)
    data, x, y, z = xyz_data(frame, spec)

    colour = _label(frame, spec.get("colour"))
    values = None
    title = str(z)

    if colour is not None and field_kind(frame[colour]) == "numeric":
        values = _numeric(frame, colour).reindex(data.index)
        title = str(colour)

    camera = spec.get("camera") or "isometric"

    if camera not in CAMERA_VIEWS:
        raise ValueError("Choose a camera: isometric, top, front or side.")

    return {
        "spec": spec,
        "data": data,
        "x": str(x),
        "y": str(y),
        "z": str(z),
        "values": values,
        "title": title,
        "cmap": MATPLOTLIB_CMAP[colour_scale_name(spec)],
        "camera": camera,
        "dark": spec.get("theme") == "dark",
        "mode": spec.get("render_mode") or "points",
    }


def _render_pyvista(prep: dict) -> dict:
    try:
        import pyvista as pv
    except Exception as error:
        raise RuntimeError(f"PyVista could not be loaded ({type(error).__name__}: {error})") from error

    data = prep["data"]

    if len(data) > MAX_PYVISTA_POINTS:
        data = data.sample(MAX_PYVISTA_POINTS, random_state=0)

    cloud = pv.PolyData(np.column_stack([data["x"], data["y"], data["z"]]))

    if prep["values"] is not None:
        cloud["value"] = prep["values"].loc[data.index].to_numpy()
    else:
        cloud["value"] = data["z"].to_numpy()

    dark = prep["dark"]
    plotter = pv.Plotter(off_screen=True, window_size=[1100, 760])
    plotter.set_background("#0f1d24" if dark else "white")
    scalar_bar = {"title": prep["title"]}

    if prep["mode"] == "surface":
        plotter.add_mesh(
            cloud.delaunay_2d(),
            scalars="value",
            cmap=prep["cmap"],
            smooth_shading=True,
            show_scalar_bar=True,
            scalar_bar_args=scalar_bar,
        )
    else:
        plotter.add_mesh(
            cloud,
            scalars="value",
            cmap=prep["cmap"],
            render_points_as_spheres=True,
            point_size=9,
            show_scalar_bar=True,
            scalar_bar_args=scalar_bar,
        )

    plotter.show_bounds(
        xtitle=prep["x"], ytitle=prep["y"], ztitle=prep["z"], color="white" if dark else "black"
    )
    plotter.add_axes()

    views = {
        "isometric": plotter.view_isometric,
        "top": plotter.view_xy,
        "front": plotter.view_xz,
        "side": plotter.view_yz,
    }
    views[prep["camera"]]()

    with tempfile.TemporaryDirectory() as folder:
        path = os.path.join(folder, "render.png")
        plotter.screenshot(path)
        plotter.close()

        with open(path, "rb") as handle:
            encoded = base64.b64encode(handle.read()).decode("ascii")

    return {"png": encoded, "points": int(len(data)), "mode": prep["mode"]}


def _render_matplotlib(prep: dict) -> dict:
    dark = prep["dark"]
    text = "#eef6f8" if dark else "#0f1d24"
    background = "#0f1d24" if dark else "white"

    fig = plt.figure(figsize=(11, 7.6), dpi=110)
    fig.patch.set_facecolor(background)
    ax = fig.add_subplot(projection="3d")
    ax.set_facecolor(background)

    elevation, azimuth = CAMERA_VIEWS[prep["camera"]]
    ax.view_init(elev=elevation, azim=azimuth)

    if prep["mode"] == "surface":
        xs, ys, surface, _ = interpolate_grid(prep["data"], gridding_options(prep["spec"]))
        grid_x, grid_y = np.meshgrid(xs, ys)
        mappable = ax.plot_surface(
            grid_x,
            grid_y,
            np.ma.masked_invalid(surface),
            cmap=prep["cmap"],
            linewidth=0,
            antialiased=True,
        )
        label = prep["z"]
        points = int(len(prep["data"]))
    else:
        data = prep["data"]

        if len(data) > MAX_MATPLOTLIB_POINTS:
            data = data.sample(MAX_MATPLOTLIB_POINTS, random_state=0)

        values = prep["values"].loc[data.index] if prep["values"] is not None else data["z"]
        mappable = ax.scatter(
            data["x"], data["y"], data["z"],
            c=values, cmap=prep["cmap"], s=26, depthshade=False, edgecolors="none",
        )
        label = prep["title"]
        points = int(len(data))

    colourbar = fig.colorbar(mappable, ax=ax, shrink=0.6, pad=0.1)
    colourbar.set_label(label, color=text)
    colourbar.ax.tick_params(colors=text)

    ax.set_xlabel(prep["x"], color=text)
    ax.set_ylabel(prep["y"], color=text)
    ax.set_zlabel(prep["z"], color=text)
    ax.tick_params(colors=text)

    for axis in (ax.xaxis, ax.yaxis, ax.zaxis):
        axis.set_pane_color((0, 0, 0, 0))

    buffer = io.BytesIO()
    fig.savefig(buffer, format="png", facecolor=fig.get_facecolor(), bbox_inches="tight")
    plt.close(fig)

    return {
        "png": base64.b64encode(buffer.getvalue()).decode("ascii"),
        "points": points,
        "mode": prep["mode"],
    }


def render_png(frame, spec: dict) -> dict:
    """Draws the chosen points or surface. PyVista is used when it works; otherwise matplotlib."""
    prep = _prepare(frame, spec)

    try:
        result = _render_pyvista(prep)
        return {**result, "renderer": "pyvista"}
    except Exception as error:
        result = _render_matplotlib(prep)
        return {
            **result,
            "renderer": "matplotlib",
            "note": f"PyVista could not draw this on this computer, so matplotlib drew it instead. Reason: {error}",
        }