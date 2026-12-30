"""
High-resolution terrain still images from a contour grid.

Engines
  matplotlib  CPU rendering. Works on any Windows machine. Draws boundary gaps.
  pyvista     OpenGL rendering with anti-aliasing. Does not yet draw boundary gaps,
              so grids with gaps are drawn with matplotlib.
"""

from __future__ import annotations

import io
import math
from dataclasses import dataclass

import numpy as np
from scipy.interpolate import RegularGridInterpolator

COLOURMAPS = ("gist_earth", "terrain", "viridis", "magma", "cividis", "turbo")
RESOLUTIONS = {"1280x720": 1280, "1920x1080": 1920, "3840x2160": 3840}
ENGINES = ("auto", "matplotlib", "pyvista")

MIN_NODES = 100
MATPLOTLIB_MAX_NODES = 300
PYVISTA_MAX_NODES = 400


class TerrainError(ValueError):
    """The grid or the settings cannot be drawn. The message is safe to show the user."""


@dataclass(frozen=True)
class RenderSettings:
    nodes: int = 300
    exaggeration: float = 2.0
    azimuth: float = 315.0           # direction the light comes from
    light_elevation: float = 40.0    # height of the light above the ground
    colormap: str = "gist_earth"
    resolution: str = "1920x1080"
    engine: str = "auto"
    camera_azimuth: float = 0.0      # rotation of the model around its vertical axis
    camera_elevation: float = 35.0   # camera tilt above the ground
    zoom: float = 1.0
    anti_alias: bool = True


@dataclass(frozen=True)
class RenderResult:
    data: bytes   # PNG bytes
    engine: str   # the engine that actually drew the image
    note: str     # empty when everything went as requested


@dataclass(frozen=True)
class Prepared:
    x: np.ndarray
    y: np.ndarray
    z: np.ndarray    # NaN where the boundary has no terrain
    low: float
    high: float
    note: str


def _validate(settings: RenderSettings) -> None:
    if settings.colormap not in COLOURMAPS:
        raise TerrainError(f"Choose a colour ramp from: {', '.join(COLOURMAPS)}.")
    if settings.resolution not in RESOLUTIONS:
        raise TerrainError("Choose an output size: 1280x720, 1920x1080 or 3840x2160.")
    if settings.engine not in ENGINES:
        raise TerrainError("Choose a rendering engine: auto, matplotlib or pyvista.")
    if not (MIN_NODES <= settings.nodes <= PYVISTA_MAX_NODES):
        raise TerrainError(f"Grid nodes must be between {MIN_NODES} and {PYVISTA_MAX_NODES}.")
    if not (0.5 <= settings.exaggeration <= 5.0):
        raise TerrainError("Vertical exaggeration must be between 0.5 and 5.")
    if not (10 <= settings.light_elevation <= 80):
        raise TerrainError("Light height must be between 10 and 80 degrees.")
    if not (5 <= settings.camera_elevation <= 85):
        raise TerrainError("Camera tilt must be between 5 and 85 degrees.")
    if not (0.5 <= settings.zoom <= 3.0):
        raise TerrainError("Zoom must be between 0.5 and 3.")


def clean_grid(xs, ys, z, fill_gaps: bool = True) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Ascending X and Y axes and the height grid.

    fill_gaps=True copies the nearest real value into blank cells (kept for other callers).
    fill_gaps=False leaves blank cells as NaN, so cells outside the boundary stay empty.
    """
    x = np.asarray(xs, dtype=float)
    y = np.asarray(ys, dtype=float)
    values = np.array(
        [[np.nan if value is None else float(value) for value in row] for row in z],
        dtype=float,
    )

    if values.ndim != 2 or values.shape != (y.size, x.size):
        raise TerrainError("The grid size does not match the X and Y values.")
    if x.size < 3 or y.size < 3:
        raise TerrainError("At least a 3 × 3 grid is needed to draw terrain.")
    if not np.isfinite(values).any():
        raise TerrainError("The grid has no values to draw.")

    if x[0] > x[-1]:
        x, values = x[::-1], values[:, ::-1]
    if y[0] > y[-1]:
        y, values = y[::-1], values[::-1, :]

    if fill_gaps:
        from scipy import ndimage

        finite = np.isfinite(values)
        if not finite.all():
            nearest = ndimage.distance_transform_edt(~finite, return_distances=False, return_indices=True)
            values = values[tuple(nearest)]

    return x, y, values


def _resample(x: np.ndarray, y: np.ndarray, values: np.ndarray, nodes: int):
    """Interpolates the grid onto nodes × nodes evenly spaced points. Gaps stay NaN."""
    interpolator = RegularGridInterpolator((y, x), values, method="linear", bounds_error=False, fill_value=np.nan)
    new_x = np.linspace(x[0], x[-1], nodes)
    new_y = np.linspace(y[0], y[-1], nodes)
    grid_y, grid_x = np.meshgrid(new_y, new_x, indexing="ij")
    new_z = interpolator(np.column_stack([grid_y.ravel(), grid_x.ravel()])).reshape(grid_y.shape)
    return new_x, new_y, new_z


def _prepare(xs, ys, z, settings: RenderSettings, max_nodes: int) -> Prepared:
    x, y, values = clean_grid(xs, ys, z, fill_gaps=False)
    nodes = min(settings.nodes, max_nodes)
    note = f"Grid reduced to {nodes} nodes per side." if nodes < settings.nodes else ""
    px, py, pz = _resample(x, y, values, nodes)

    if not np.isfinite(pz).any():
        raise TerrainError("No heights fall inside the boundary, so there is nothing to draw.")

    return Prepared(px, py, pz, float(np.nanmin(pz)), float(np.nanmax(pz)), note)


def _light_direction(azimuth: float, elevation: float) -> np.ndarray:
    """Unit vector towards the light, with azimuth clockwise from north."""
    az = math.radians(azimuth)
    el = math.radians(elevation)
    return np.array([math.cos(el) * math.sin(az), math.cos(el) * math.cos(az), math.sin(el)])


def _draw_matplotlib(p: Prepared, settings: RenderSettings, width: int) -> bytes:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib import cm
    from matplotlib.colors import LightSource, Normalize

    cmap = matplotlib.colormaps[settings.colormap]
    relief = (p.high - p.low) or 1.0
    span_x = float(p.x[-1] - p.x[0]) or 1.0
    span_y = float(p.y[-1] - p.y[0]) or 1.0

    # Cells outside the boundary: shade them with a placeholder, then make them transparent.
    outside = ~np.isfinite(p.z)
    z_for_shading = np.where(outside, p.low, p.z)

    light = LightSource(azdeg=settings.azimuth % 360.0, altdeg=settings.light_elevation)
    rgb = light.shade(
        z_for_shading,
        cmap=cmap,
        vmin=p.low,
        vmax=p.high,
        vert_exag=settings.exaggeration,
        blend_mode="soft",
    )
    alpha = np.where(outside, 0.0, 1.0)
    rgba = np.dstack([rgb[..., :3], alpha])

    drawn = np.ma.masked_array((p.z - p.low) * settings.exaggeration, mask=outside)
    box_height = relief * settings.exaggeration

    dpi = width / 16.0
    fig = plt.figure(figsize=(16, 9), dpi=dpi, facecolor="#0b1820")
    ax = fig.add_subplot(111, projection="3d")
    ax.set_facecolor("#0b1820")
    ax.set_axis_off()
    ax.set_box_aspect((span_x, span_y, box_height))
    ax.set_zlim(0, box_height)
    ax.view_init(elev=settings.camera_elevation, azim=-60 + settings.camera_azimuth)
    ax.dist = 10 / settings.zoom

    grid_x, grid_y = np.meshgrid(p.x, p.y)
    ax.plot_surface(
        grid_x,
        grid_y,
        drawn,
        facecolors=rgba,
        rstride=1,
        cstride=1,
        linewidth=0,
        antialiased=True,
        shade=False,
    )

    mappable = cm.ScalarMappable(norm=Normalize(vmin=p.low, vmax=p.high), cmap=cmap)
    mappable.set_array([])
    bar = fig.colorbar(mappable, ax=ax, shrink=0.55, pad=0.02)
    bar.set_label("Elevation (Z units)", color="white")
    bar.ax.tick_params(colors="white")
    bar.outline.set_edgecolor("white")

    buffer = io.BytesIO()
    fig.savefig(buffer, format="png", dpi=dpi, facecolor=fig.get_facecolor())
    plt.close(fig)
    return buffer.getvalue()


def _draw_pyvista(p: Prepared, settings: RenderSettings, width: int) -> bytes:
    import matplotlib.image as mpimg
    import pyvista as pv

    height = width * 9 // 16

    heights = (p.z - p.low) * settings.exaggeration
    grid_x, grid_y = np.meshgrid(p.x, p.y)
    mesh = pv.StructuredGrid(grid_x, grid_y, heights)
    mesh["elevation"] = p.z.ravel(order="F")
    mesh = mesh.extract_surface(algorithm="dataset_surface").compute_normals(
        cell_normals=False, point_normals=True, inplace=False
    )

    centre = np.array(mesh.center)
    bounds = mesh.bounds
    span = max(bounds[1] - bounds[0], bounds[3] - bounds[2], bounds[5] - bounds[4], 1e-9)

    plotter = pv.Plotter(off_screen=True, window_size=[width, height])
    try:
        plotter.set_background("#0b1820")
        plotter.add_mesh(
            mesh,
            scalars="elevation",
            cmap=settings.colormap,
            n_colors=256,
            smooth_shading=True,
            specular=0.2,
            show_scalar_bar=True,
            scalar_bar_args={"title": "Elevation (Z units)", "color": "white"},
        )

        plotter.remove_all_lights()
        direction = _light_direction(settings.azimuth, settings.light_elevation)
        plotter.add_light(
            pv.Light(position=tuple(centre + direction * span * 3), focal_point=tuple(centre), intensity=1.0)
        )
        plotter.add_light(
            pv.Light(
                position=tuple(centre + np.array([0.0, 0.0, span * 3])),
                focal_point=tuple(centre),
                intensity=0.3,
            )
        )

        distance = span * 1.8 / settings.zoom
        az = math.radians(settings.camera_azimuth)
        el = math.radians(settings.camera_elevation)
        position = centre + distance * np.array(
            [math.cos(el) * math.sin(az), math.cos(el) * math.cos(az), math.sin(el)]
        )
        plotter.camera_position = [tuple(position), tuple(centre), (0.0, 0.0, 1.0)]

        if settings.anti_alias:
            plotter.enable_anti_aliasing("ssaa")

        image = plotter.screenshot(return_img=True)
    finally:
        plotter.close()

    buffer = io.BytesIO()
    mpimg.imsave(buffer, image, format="png")
    return buffer.getvalue()


def render_terrain(xs, ys, z, settings: RenderSettings) -> RenderResult:
    """One shaded terrain image (PNG) at the chosen camera angle."""
    _validate(settings)
    width = RESOLUTIONS[settings.resolution]

    if settings.engine == "pyvista":
        prepared = _prepare(xs, ys, z, settings, PYVISTA_MAX_NODES)

        # PyVista does not draw boundary gaps yet. Use matplotlib so the shape is kept.
        if not np.isfinite(prepared.z).all():
            prepared = _prepare(xs, ys, z, settings, MATPLOTLIB_MAX_NODES)
            png = _draw_matplotlib(prepared, settings, width)
            note = "PyVista does not draw boundary gaps yet, so Matplotlib drew the image."
            return RenderResult(data=png, engine="matplotlib", note=" ".join(item for item in (note, prepared.note) if item))

        try:
            png = _draw_pyvista(prepared, settings, width)
            return RenderResult(data=png, engine="pyvista", note=prepared.note)
        except Exception as error:
            # OpenGL support differs between machines, so fall back rather than fail.
            fallback = f"PyVista could not start ({type(error).__name__}), so Matplotlib drew the image."
            prepared = _prepare(xs, ys, z, settings, MATPLOTLIB_MAX_NODES)
            png = _draw_matplotlib(prepared, settings, width)
            return RenderResult(data=png, engine="matplotlib", note=" ".join(item for item in (fallback, prepared.note) if item))

    prepared = _prepare(xs, ys, z, settings, MATPLOTLIB_MAX_NODES)
    png = _draw_matplotlib(prepared, settings, width)
    return RenderResult(data=png, engine="matplotlib", note=prepared.note)