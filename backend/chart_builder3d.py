
from __future__ import annotations

import json
import math
import re


import numpy as np
import pandas as pd
import plotly.graph_objects as go
from plotly.colors import get_colorscale, hex_to_rgb
from scipy.interpolate import LinearNDInterpolator
from scipy.spatial import Delaunay

try:
    from .chart_builder import MAX_POINTS, _describe, _label, _numeric, _round, field_kind, select_rows
except ImportError:
    from chart_builder import MAX_POINTS, _describe, _label, _numeric, _round, field_kind, select_rows

THREE_D_CHARTS = {"scatter3d", "surface", "mesh", "contour"}
GRIDDING = {"kriging", "idw", "linear"}
VARIOGRAMS = {"auto", "linear", "spherical", "exponential", "gaussian"}
FIT_MODELS = ("linear", "spherical", "exponential", "gaussian")
MIN_GRID = 40
MAX_GRID = 160
MIN_NODES = 10
MAX_NODES = 400
MIN_CONTOUR_INTERVAL = 0.5
MAX_CONTOUR_LEVELS = 200
LAG_BINS = 12
MIN_PAIRS_PER_BIN = 5
LOO_LIMIT = 150

COLOUR_SCALES = {
    "Viridis", "Plasma", "Cividis", "Inferno", "Magma", "Turbo",
    "RdBu", "Earth", "Blues", "Greens", "Jet", "Hot", "Grayscale",
}
CAMERAS = {
    "isometric": dict(x=1.6, y=1.6, z=1.0),
    "top": dict(x=0.0, y=0.0, z=2.4),
    "front": dict(x=0.0, y=-2.4, z=0.4),
    "side": dict(x=2.4, y=0.0, z=0.4),
}

def grayscale_scale(dark: bool) -> list:
    """
    A full grey spectrum so each contour band gets its own shade.
    Light view: black through mid grey to light grey.
    Dark view: dark grey through mid grey to white.
    The background stays transparent, as with the other colour scales.
    """
    if dark:
        return [
            [0.00, "#3a4248"],
            [0.25, "#5f6b73"],
            [0.50, "#8f9aa2"],
            [0.75, "#c4cdd3"],
            [1.00, "#ffffff"],
        ]
    return [
        [0.00, "#000000"],
        [0.25, "#3c3c3c"],
        [0.50, "#7a7a7a"],
        [0.75, "#b5b5b5"],
        [1.00, "#e6e6e6"],
    ]

def colour_scale_name(spec: dict):
    name = spec.get("colourscale") or "Viridis"

    if name == "Grayscale":
        return grayscale_scale(spec.get("theme") == "dark")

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


def grid_size(count: int) -> int:
    """A finer grid for more samples: about six cells per sample along each side, within limits."""
    return int(min(MAX_GRID, max(MIN_GRID, round(6 * math.sqrt(count)))))


def contour_interval(spec: dict, low: float, high: float) -> float:
    """
    The contour interval in the units of Z. If the user gave one, it is checked and used.
    If not, a sensible interval is chosen automatically. Either way the interval is never
    below MIN_CONTOUR_INTERVAL and never gives more than MAX_CONTOUR_LEVELS levels.
    """
    span = high - low
    raw = spec.get("contour_interval")

    if raw is None or raw == "":
        if span <= 0:
            return max(MIN_CONTOUR_INTERVAL, 1.0)
        magnitude = 10 ** math.floor(math.log10(span / 12))
        candidate = next(m * magnitude for m in (1, 2, 2.5, 5, 10) if m * magnitude >= span / 12)
        interval = max(MIN_CONTOUR_INTERVAL, candidate)
    else:
        try:
            interval = float(raw)
        except (TypeError, ValueError) as error:
            raise ValueError("The contour interval must be a number.") from error

        if not math.isfinite(interval) or interval < MIN_CONTOUR_INTERVAL:
            raise ValueError(f"The contour interval must be at least {MIN_CONTOUR_INTERVAL} in the units of Z.")

    if span > 0 and span / interval > MAX_CONTOUR_LEVELS:
        needed = math.ceil(span / MAX_CONTOUR_LEVELS * 100) / 100
        raise ValueError(
            f"That interval would draw {math.ceil(span / interval):,} contour levels, more than the "
            f"{MAX_CONTOUR_LEVELS} allowed. Use an interval of at least {needed} to keep the chart readable."
        )

    return interval


def contour_levels(low: float, high: float, interval: float) -> dict:
    """Contour levels on multiples of the interval, covering the data's range."""
    return dict(
        start=math.floor(low / interval) * interval,
        end=math.ceil(high / interval) * interval,
        size=interval,
    )


# ------------------------------------------------------------------ variogram

def _number(options: dict, key: str, default: float) -> float:
    value = options.get(key)

    if value is None or value == "":
        return default

    try:
        return float(value)
    except (TypeError, ValueError) as error:
        raise ValueError(f"{key} must be a number.") from error


def _pair_distance(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    return np.hypot(a[:, None, 0] - b[None, :, 0], a[:, None, 1] - b[None, :, 1])


def _gamma(h, model: str, nugget: float, slope: float, sill: float, span: float) -> np.ndarray:
    """The variogram: how much two samples differ, as a function of the distance h between them."""
    h = np.asarray(h, dtype=float)

    if model == "linear":
        out = nugget + slope * h
    else:
        ratio = h / span

        if model == "spherical":
            body = np.where(ratio >= 1, 1.0, 1.5 * ratio - 0.5 * ratio ** 3)
        elif model == "exponential":
            body = 1 - np.exp(-3 * ratio)
        else:
            body = 1 - np.exp(-3 * ratio ** 2)

        out = nugget + sill * body

    return np.where(h == 0, 0.0, out)


def _empirical_variogram(xy: np.ndarray, values: np.ndarray):
    """
    The variogram measured from the data: for pairs of samples in each distance band, half the
    average squared difference of their values. Uses distances up to half the largest separation.
    """
    i, j = np.triu_indices(len(xy), k=1)
    lags = np.hypot(xy[i, 0] - xy[j, 0], xy[i, 1] - xy[j, 1])
    squares = 0.5 * (values[i] - values[j]) ** 2
    edges = np.linspace(0, lags.max() / 2, LAG_BINS + 1)
    band = np.digitize(lags, edges) - 1

    centres, gammas, counts = [], [], []

    for b in range(LAG_BINS):
        mask = band == b

        if mask.sum() >= MIN_PAIRS_PER_BIN:
            centres.append(lags[mask].mean())
            gammas.append(squares[mask].mean())
            counts.append(int(mask.sum()))

    return np.array(centres), np.array(gammas), np.array(counts, dtype=float)


def _fit_variogram(model: str, lags, gammas, counts, extent: float, variance: float):
    """The parameters of one model that best match the measured variogram, and how well they match."""
    weights = counts / np.maximum(lags, 1e-9) ** 2
    nuggets = variance * np.array([0.0, 0.02, 0.05, 0.1, 0.2, 0.3])
    best_params, best_error = None, np.inf

    if model == "linear":
        top = float(np.max(gammas / np.maximum(lags, 1e-9)))
        for nugget in nuggets:
            for slope in np.linspace(0.0, 3 * top, 60):
                params = dict(model=model, nugget=float(nugget), slope=float(slope), sill=variance, span=1.0)
                error = float(np.sum(weights * (gammas - _gamma(lags, **params)) ** 2))
                if error < best_error:
                    best_params, best_error = params, error
    else:
        for nugget in nuggets:
            for sill in variance * np.linspace(0.4, 1.2, 8):
                for span in extent * np.linspace(0.05, 1.0, 20):
                    params = dict(model=model, nugget=float(nugget), slope=0.0, sill=float(sill), span=float(span))
                    error = float(np.sum(weights * (gammas - _gamma(lags, **params)) ** 2))
                    if error < best_error:
                        best_params, best_error = params, error

    return best_params, best_error


# ------------------------------------------------------------------ kriging

def _solve(matrix: np.ndarray, rhs: np.ndarray) -> np.ndarray:
    try:
        return np.linalg.solve(matrix, rhs)
    except np.linalg.LinAlgError:
        return np.linalg.lstsq(matrix, rhs, rcond=None)[0]


def _krige(xy, values, targets, params: dict, neighbours: int | None = None):
    """
    Ordinary kriging. Each target is estimated as a weighted average of the samples, with the
    weights set by the variogram so the estimate is unbiased. Returns the estimates and the
    distance from each target to each sample.
    """
    n = len(xy)
    gamma_ss = _gamma(_pair_distance(xy, xy), **params)
    dist = _pair_distance(targets, xy)

    k = int(neighbours) if neighbours else (n if n <= 200 else 64)
    k = max(3, min(k, n))

    if k >= n:
        matrix = np.ones((n + 1, n + 1))
        matrix[:n, :n] = gamma_ss
        matrix[n, n] = 0.0
        inverse = np.linalg.pinv(matrix)
        rhs = np.ones((len(targets), n + 1))
        rhs[:, :n] = _gamma(dist, **params)
        estimates = (rhs @ inverse)[:, :n] @ values
    else:
        estimates = np.empty(len(targets))

        for i in range(len(targets)):
            idx = np.argpartition(dist[i], k - 1)[:k]
            matrix = np.ones((k + 1, k + 1))
            matrix[:k, :k] = gamma_ss[np.ix_(idx, idx)]
            matrix[k, k] = 0.0
            rhs = np.ones(k + 1)
            rhs[:k] = _gamma(dist[i, idx], **params)
            estimates[i] = _solve(matrix, rhs)[:k] @ values[idx]

    return estimates, dist


def _leave_one_out(xy, values, params: dict) -> dict:
    """Each sample is predicted from all the others. The differences are the surface's error at the samples."""
    errors = np.empty(len(xy))

    for i in range(len(xy)):
        keep = np.arange(len(xy)) != i
        predicted, _ = _krige(xy[keep], values[keep], xy[i:i + 1], params)
        errors[i] = predicted[0] - values[i]

    return {
        "rmse": float(np.sqrt(np.mean(errors ** 2))),
        "mae": float(np.mean(np.abs(errors))),
        "bias": float(np.mean(errors)),
    }


def _auto_variogram(xy, values):
    """Measures the data's spatial correlation, fits each model, and keeps the most accurate."""
    lags, gammas, counts = _empirical_variogram(xy, values)
    extent = float(np.hypot(*(xy.max(axis=0) - xy.min(axis=0))))
    variance = float(np.var(values)) or 1.0

    if len(lags) < 3:
        raise ValueError("Too few sample pairs to measure the variogram. Use a set variogram instead.")

    fitted, fit_errors = {}, {}

    for model in FIT_MODELS:
        fitted[model], fit_errors[model] = _fit_variogram(model, lags, gammas, counts, extent, variance)

    info = {
        "variogram_source": "fitted to your data",
        "measured_lags": len(lags),
    }

    if len(xy) <= LOO_LIMIT:
        scores = {model: _leave_one_out(xy, values, fitted[model]) for model in FIT_MODELS}
        best = min(scores, key=lambda model: scores[model]["rmse"])
        info.update(
            best_model=best,
            loocv_rmse_m=round(scores[best]["rmse"], 4),
            loocv_mae_m=round(scores[best]["mae"], 4),
            loocv_bias_m=round(scores[best]["bias"], 4),
            model_comparison="; ".join(f"{model} RMSE {scores[model]['rmse']:.3f} m" for model in FIT_MODELS),
        )
    else:
        best = min(fit_errors, key=fit_errors.get)
        info.update(
            best_model=best,
            loocv_note=f"Leave-one-out error not calculated for more than {LOO_LIMIT} samples.",
        )

    return fitted[best], info


def _kriging(xy, values, targets, options):
    """Resolves the variogram (fitted or set by the user), then estimates every target."""
    model = str(options.get("variogram") or "auto").lower()

    if model not in VARIOGRAMS:
        raise ValueError("Choose a variogram: auto, linear, spherical, exponential or gaussian.")

    if model == "auto":
        params, info = _auto_variogram(xy, values)
    else:
        extent = float(np.hypot(*(xy.max(axis=0) - xy.min(axis=0))))
        nugget = _number(options, "nugget", 0.0)
        slope = _number(options, "slope", 1.0)
        sill = _number(options, "sill", float(np.var(values)) or 1.0)
        span = _number(options, "range", extent / 2 if extent else 1.0)

        if nugget < 0 or slope < 0 or sill <= 0 or span <= 0:
            raise ValueError("The nugget and slope cannot be negative, and the sill and range must be positive.")

        params = dict(model=model, nugget=nugget, slope=slope, sill=sill, span=span)
        info = {"variogram_source": "set by you"}

    estimates, dist = _krige(xy, values, targets, params, options.get("neighbours"))

    details = {
        "variogram": params["model"],
        "nugget": round(params["nugget"], 6),
        "slope": round(params["slope"], 6),
        "sill": round(params["sill"], 6),
        "range": round(params["span"], 3),
        **info,
    }
    return estimates, dist, details


def _idw(xy, values, targets, power: float):
    dist = _pair_distance(targets, xy)
    exact = dist < 1e-12
    weights = 1.0 / np.where(exact, 1.0, dist) ** power
    estimates = (weights @ values) / weights.sum(axis=1)
    rows = exact.any(axis=1)
    estimates[rows] = values[exact[rows].argmax(axis=1)]
    return estimates, dist, {"power": power}


def interpolate_grid(points: pd.DataFrame, options: dict | None = None):
    """
    Grids the samples (columns x, y, z) onto a regular grid.
    Returns the grid positions, the surface (NaN only where blanking is on and outside the samples),
    and checks that describe how the surface was made and how accurate it is at the samples.
    """
    options = options or {}
    method = str(options.get("gridding") or "kriging").lower()

    if method not in GRIDDING:
        raise ValueError("Choose a gridding method: kriging, idw or linear.")

    grouped = points.groupby(["x", "y"], as_index=False)["z"].mean()
    duplicates = int(len(points) - len(grouped))

    if len(grouped) < 3:
        raise ValueError("At least three different locations are needed to draw a contour or surface.")

    xy = grouped[["x", "y"]].to_numpy(dtype=float)
    values = grouped["z"].to_numpy(dtype=float)

    try:
        hull = Delaunay(xy)
    except Exception as error:
        raise ValueError("The points lie on one straight line, so no surface can be drawn through them.") from error

    nodes = int(_number(options, "grid_nodes", grid_size(len(grouped))))

    if not MIN_NODES <= nodes <= MAX_NODES:
        raise ValueError(f"The grid must be between {MIN_NODES} and {MAX_NODES} nodes per side.")

    xs = np.linspace(xy[:, 0].min(), xy[:, 0].max(), nodes)
    ys = np.linspace(xy[:, 1].min(), xy[:, 1].max(), nodes)
    grid_x, grid_y = np.meshgrid(xs, ys)
    targets = np.column_stack([grid_x.ravel(), grid_y.ravel()])

    if method == "kriging":
        estimates, dist, details = _kriging(xy, values, targets, options)
    elif method == "idw":
        estimates, dist, details = _idw(xy, values, targets, _number(options, "power", 2.0))
    else:
        estimates = LinearNDInterpolator(xy, values)(targets)
        dist = _pair_distance(targets, xy)
        details = {}

    if options.get("blank_outside"):
        estimates = np.where(hull.find_simplex(targets) < 0, np.nan, estimates)

    surface = estimates.reshape(grid_x.shape)
    inside = np.isfinite(surface)
    nearest = dist.min(axis=1)

    checks = {
        "gridding": method,
        **details,
        "grid": f"{nodes} x {nodes}",
        "samples": int(len(points)),
        "distinct_locations": int(len(grouped)),
        "duplicate_locations_averaged": duplicates,
        "coverage_percent": round(100 * float(inside.mean()), 1),
        "data_min": _round(values.min()),
        "data_max": _round(values.max()),
        "surface_min": _round(np.nanmin(surface)) if inside.any() else None,
        "surface_max": _round(np.nanmax(surface)) if inside.any() else None,
        "nodes_beyond_range_percent": round(100 * float((nearest > details.get("range", np.inf)).mean()), 1)
        if "range" in details else None,
    }

    if checks["surface_min"] is not None:
        checks["within_data_range"] = bool(
            checks["surface_min"] >= checks["data_min"] - 1e-9 and checks["surface_max"] <= checks["data_max"] + 1e-9
        )

    if method == "kriging":
        reproduced, _, _ = _kriging(xy, values, xy, {**options, "variogram": details["variogram"]})
        checks["sample_reproduction_error"] = _round(np.max(np.abs(reproduced - values)))

    return xs, ys, surface, checks


def _sample_hover(name: str) -> str:
    return f"x=%{{x:.6g}}<br>y=%{{y:.6g}}<br>{name}=%{{customdata:.6g}}<extra>sample</extra>"


def gridding_options(spec: dict) -> dict:
    """The gridding settings the user chose, passed straight through to interpolate_grid."""
    keys = ("gridding", "variogram", "nugget", "slope", "sill", "range", "neighbours", "blank_outside", "grid_nodes", "power")
    return {key: spec[key] for key in keys if spec.get(key) not in (None, "")}

def _to_rgb(colour: str) -> tuple:
    """A Plotly colour string (rgb(...) or #hex) as three numbers from 0 to 255."""
    if colour.startswith("#"):
        return tuple(float(v) for v in hex_to_rgb(colour))
    return tuple(float(v) for v in re.findall(r"[\d.]+", colour)[:3])


def _readable(rgb: tuple, dark: bool) -> str:
    """
    Keeps a colour visible against the background. On a light background, very light colours are
    darkened. On a dark background, very dark colours are lightened. Mid-tones are left unchanged.
    """
    r, g, b = rgb
    brightness = 0.2126 * r + 0.7152 * g + 0.0722 * b

    if not dark and brightness > 150:
        amount = min(0.75, (brightness - 150) / 105 * 0.75)
        r, g, b = (c * (1 - amount) + ink * amount for c, ink in zip((r, g, b), (20, 30, 36)))
    elif dark and brightness < 110:
        amount = min(0.75, (110 - brightness) / 110 * 0.75)
        r, g, b = (c * (1 - amount) + ink * amount for c, ink in zip((r, g, b), (230, 236, 240)))

    return f"rgb({r:.0f},{g:.0f},{b:.0f})"


def contour_colours(spec: dict) -> list:
    """The chosen colour scale as stops that stay visible on the current theme."""
    name = spec.get("colourscale") or "Viridis"
    dark = spec.get("theme") == "dark"

    if name == "Grayscale":
        base = [[0.0, "#000000"], [1.0, "#ffffff"]]
    else:
        base = get_colorscale(name.lower())

    return [[position, _readable(_to_rgb(colour), dark)] for position, colour in base]

def _figure(chart, data, colour_values, colour_title, scale, zname, show_points, options, spec, warnings):
    fig = go.Figure()
    checks = None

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
        xs, ys, surface, checks = interpolate_grid(data, options)
        fig.add_surface(x=xs, y=ys, z=surface, colorscale=scale, colorbar=dict(title=zname), opacity=0.95)

        if show_points:
            fig.add_scatter3d(
                x=data["x"], y=data["y"], z=data["z"], mode="markers",
                marker=dict(size=3, color="#ffffff", line=dict(color="#0f1d24", width=1)),
                name="Samples", customdata=data["z"], hovertemplate=_sample_hover(zname),
            )

    elif chart == "mesh":
        triangles = Delaunay(np.column_stack([data["x"], data["y"]])).simplices
        fig.add_mesh3d(
            x=data["x"], y=data["y"], z=data["z"],
            i=triangles[:, 0], j=triangles[:, 1], k=triangles[:, 2],
            intensity=data["z"], colorscale=scale, colorbar=dict(title=dict(text=zname, side="right"), x=1.02, xanchor="left", thickness=16, len=0.8), opacity=0.92,
        )

    elif chart == "contour":
        xs, ys, surface, checks = interpolate_grid(data, options)
        low, high = float(data["z"].min()), float(data["z"].max())
        interval = contour_interval(spec, low, high)
        levels = contour_levels(low, high, interval)
        filled = bool(spec.get("contour_fill"))
        every = int(spec.get("major_every") or 0)
        colorbar = dict(title=dict(text=zname, side="right"), x=1.02, xanchor="left", thickness=16, len=0.8)

        fig.add_contour(
            x=xs, y=ys, z=surface,
            colorscale=contour_colours(spec),
            colorbar=colorbar,
            line=dict(width=0.8),
            contours=dict(
                coloring="heatmap" if filled else "lines",
                showlabels=True,
                labelfont=dict(size=9),
                **levels,
            ),
            name="Contours",
            showlegend=False,
        )

        if every > 0:
            step = interval * every
            fig.add_contour(
                x=xs, y=ys, z=surface,
                            colorscale=contour_colours(spec),
                showscale=False,
                line=dict(width=2.2),
                contours=dict(
                    coloring="lines",
                    showlabels=True,
                    labelfont=dict(size=11),
                    start=math.floor(low / step) * step,
                    end=math.ceil(high / step) * step,
                    size=step,
                ),
                name="Major contours",
                showlegend=False,
                hoverinfo="skip",
            )

        checks = {**checks, "contour_interval": interval, "contour_levels": int(math.ceil((levels["end"] - levels["start"]) / interval))}

        if show_points:
            fig.add_scatter(
                x=data["x"], y=data["y"], mode="markers",
                marker=dict(size=6, color="#ffffff", line=dict(color="#0f1d24", width=1)),
                name="Samples", customdata=data["z"], hovertemplate=_sample_hover(zname),
            )

    if checks is not None and checks.get("coverage_percent", 100) < 60:
        warnings.append(
            f"Only {checks['coverage_percent']}% of the grid lies within the sample points. "
            "Contours and surfaces are drawn only where there is data."
        )

    if checks is not None and checks.get("nodes_beyond_range_percent"):
        warnings.append(
            f"{checks['nodes_beyond_range_percent']}% of the grid is farther from any sample than the variogram range. "
            "There the kriged values drift toward the average of the data."
        )

    if checks is not None and checks.get("best_model"):
        warnings.append(
            f"The {checks['best_model']} variogram was chosen from your data. Leave-one-out error: "
            f"{checks.get('loocv_rmse_m', 'not calculated')} m (typical error at a sample)."
        )

    return fig, checks


def build_three_d(frame: pd.DataFrame, spec: dict) -> dict:
    chart = spec.get("chart")
    rows_total = len(frame)
    frame = select_rows(frame, spec)
    data, x, y, z = xyz_data(frame, spec)

    scale = colour_scale_name(spec)

    if scale == "Grayscale":
        scale = grayscale_scale(spec.get("theme") == "dark")
    show_points = spec.get("show_points", True) is not False
    options = gridding_options(spec)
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

    fig, checks = _figure(chart, data, colour_values, colour_title, scale, str(z), show_points, options, spec, warnings)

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

    stats = [_describe(str(x), data["x"]), _describe(str(y), data["y"]), _describe(str(z), data["z"])]

    if checks is not None:
        stats.append({"variable": "Gridding check", **checks})

    return {
        "figure": json.loads(fig.to_json()),
        "stats": stats,
        "warnings": warnings,
        "rows_used": int(len(data)),
        "rows_total": int(rows_total),
    }