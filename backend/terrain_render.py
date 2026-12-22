"""
High-resolution terrain images from a contour grid.

Engines
  matplotlib  CPU rendering. Works on any Windows machine.
  pyvista     OpenGL rendering with anti-aliasing. Falls back to matplotlib if it cannot start.

Outputs
  render_terrain()    one image at the chosen camera angle (PNG)
  render_turntable()  an animated GIF that rotates the model through 360 degrees
"""

from __future__ import annotations

import io
import math
from dataclasses import dataclass, replace

import numpy as np
from scipy import ndimage
from scipy.interpolate import RegularGridInterpolator

COLOURMAPS = ("gist_earth", "terrain", "viridis", "magma", "cividis", "turbo")
RESOLUTIONS = {"1280x720": 1280, "1920x1080": 1920, "3840x2160": 3840}
ENGINES = ("auto", "matplotlib", "pyvista")

MIN_NODES = 100
MATPLOTLIB_MAX_NODES = 300
PYVISTA_MAX_NODES = 400

MIN_FRAMES = 4
MAX_FRAMES = 36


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
    data: bytes   # PNG or GIF bytes
    engine: str   # the engine that actually drew the image
    note: str     # empty when everything went as requested


@dataclass(frozen=True)
class Prepared:
    x: np.ndarray
    y: np.ndarray
    z: np.ndarray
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


def clean_grid(xs, ys, z) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Ascending X and Y axes and a complete grid. Blank cells take the value of the nearest real cell."""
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

    finite = np.isfinite(values)

    if not finite.all():
        nearest = ndimage.distance_transform_edt(~finite, return_distances=False, return_indices=True)
        values = values[tuple(nearest)]

    return x, y, values


def _resample(x: np.ndarray, y: np.ndarray, values: np.ndarray, nodes: int):
    """Interpolates the grid onto nodes × nodes evenly spaced points."""
    interpolator = RegularGridInterpolator((y, x), values, method="linear")
    new_x = np.linspace(x[0], x[-1], nodes)
    new_y = np.linspace(y[0], y[-1], nodes)
    grid_y, grid_x = np.meshgrid(new_y, new_x, indexing="ij")
    new_z = interpolator(np.column_stack([grid_y.ravel(), grid_x.ravel()])).reshape(grid_y.shape)
    return new_x, new_y, new_z


def prepare(xs, ys, z, settings: RenderSettings, max_nodes: int) -> Prepared:
    """Cleans and resamples the grid once. Every frame of an animation reuses the result."""
    x, y, values = clean_grid(xs, ys, z)
    nodes = min(settings.nodes, max_nodes)
    note = f"Grid reduced to {nodes} nodes per side." if nodes < settings.nodes else ""
    px, py, pz = _resample(x, y, values, nodes)
    return Prepared(px, py, pz, float(np.min(pz)), float(np.max(pz)), note)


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

    light = LightSource(azdeg=settings.azimuth % 360.0, altdeg=settings.light_elevation)
    rgb = light.shade(
        p.z,
        cmap=cmap,
        vmin=p.low,
        vmax=p.high,
        vert_exag=settings.exaggeration,
        blend_mode="soft",
    )

    drawn = (p.z - p.low) * settings.exaggeration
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
        facecolors=rgb,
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
    mesh = mesh.extract_surface().compute_normals(cell_normals=False, point_normals=True, inplace=False)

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

        # Light from the chosen direction, with a soft fill from above.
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

        # Camera: rotation (azimuth), tilt (elevation) and zoom (distance).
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


def _draw(p: Prepared, settings: RenderSettings, width: int, engine: str) -> tuple[bytes, str, str]:
    """Draws one frame. Returns (PNG bytes, engine used, note)."""
    if engine == "pyvista":
        try:
            return _draw_pyvista(p, settings, width), "pyvista", ""
        except Exception as error:
            # OpenGL support differs between machines, so fall back rather than fail.
            note = f"PyVista could not start ({type(error).__name__}), so Matplotlib drew the image."
            return _draw_matplotlib(p, settings, width), "matplotlib", note

    return _draw_matplotlib(p, settings, width), "matplotlib", ""


def _max_nodes(engine: str) -> int:
    return PYVISTA_MAX_NODES if engine == "pyvista" else MATPLOTLIB_MAX_NODES


def render_terrain(xs, ys, z, settings: RenderSettings) -> RenderResult:
    """One shaded terrain image (PNG) at the chosen camera angle."""
    _validate(settings)
    width = RESOLUTIONS[settings.resolution]
    prepared = prepare(xs, ys, z, settings, _max_nodes(settings.engine))
    png, engine, note = _draw(prepared, settings, width, settings.engine)
    notes = " ".join(item for item in (prepared.note, note) if item)
    return RenderResult(data=png, engine=engine, note=notes)


def render_turntable(
    xs,
    ys,
    z,
    settings: RenderSettings,
    frames: int = 24,
    duration_ms: int = 120,
) -> RenderResult:
    """An animated GIF that rotates the model through a full turn."""
    _validate(settings)

    if not (MIN_FRAMES <= frames <= MAX_FRAMES):
        raise TerrainError(f"Frames must be between {MIN_FRAMES} and {MAX_FRAMES}.")
    if not (40 <= duration_ms <= 1000):
        raise TerrainError("Frame duration must be between 40 and 1000 milliseconds.")

    from PIL import Image

    width = RESOLUTIONS[settings.resolution]
    prepared = prepare(xs, ys, z, settings, _max_nodes(settings.engine))

    engine_request = settings.engine
    engine_used = "matplotlib"
    notes = [prepared.note] if prepared.note else []
    images = []

    for index in range(frames):
        angle = (settings.camera_azimuth + 360.0 * index / frames) % 360.0
        frame_settings = replace(settings, camera_azimuth=angle)

        png, used, frame_note = _draw(prepared, frame_settings, width, engine_request)

        if frame_note:
            notes.append(frame_note)
            # PyVista failed once: draw the rest with Matplotlib instead of retrying every frame.
            engine_request = "matplotlib"

        engine_used = used
        frame = Image.open(io.BytesIO(png)).convert("RGB")
        images.append(frame.convert("P", palette=Image.Palette.ADAPTIVE))

    buffer = io.BytesIO()
    images[0].save(
        buffer,
        format="GIF",
        save_all=True,
        append_images=images[1:],
        duration=duration_ms,
        loop=0,
    )

    return RenderResult(
        data=buffer.getvalue(),
        engine=engine_used,
        note=" ".join(dict.fromkeys(notes)),
    )