"""
Names the points of a chart with a chosen column (for example a borehole ID).

Each plotted point is matched to its source row by its coordinates, using an exact nearest-neighbour
search (a tolerance of one part in a billion). Works on plain and encoded Plotly arrays, on animated
frames, and on 2D and 3D charts. Any problem is reported as a warning; the chart is never blocked.
"""

from __future__ import annotations

import base64

import numpy as np
import pandas as pd

POINT_TYPES = {"scatter", "scatter3d"}

class _PointIndex:
    """NumPy-based radius matching without requiring SciPy."""

    def __init__(self, points: np.ndarray):
        self.points = points

    def query_ball_point(self, queries: np.ndarray, r: float) -> list:
        matches = []
        for query in np.atleast_2d(queries):
            distances = np.linalg.norm(self.points - query, axis=1)
            matches.append(np.flatnonzero(distances <= r).tolist())
        return matches


def _as_array(value) -> np.ndarray:
    """Plotly sends numbers either as a plain list or as encoded binary ({'dtype', 'bdata'})."""
    if value is None:
        return np.array([], dtype=float)

    if isinstance(value, dict) and "bdata" in value:
        raw = base64.b64decode(value["bdata"])
        return np.frombuffer(raw, dtype=np.dtype(value.get("dtype", "f8"))).astype(float)

    return np.asarray([np.nan if item is None else item for item in value], dtype=float)


def _numbers(frame: pd.DataFrame, column: str) -> np.ndarray:
    return pd.to_numeric(frame[column], errors="coerce").to_numpy(dtype=float)


def _names(frame: pd.DataFrame, column: str) -> np.ndarray:
    cleaned = []

    for value in frame[column].tolist():
        text = "" if value is None or (isinstance(value, float) and np.isnan(value)) else str(value).strip()
        cleaned.append("" if text in ("nan", "None") else text)

    return np.array(cleaned, dtype=object)


def _label_for(index_lists, names) -> list:
    labels = []

    for matches in index_lists:
        seen = []

        for position in matches:
            name = names[position]

            if name and name not in seen:
                seen.append(name)

        labels.append(", ".join(seen))

    return labels


def _style(trace: dict, labels: list) -> None:
    trace["text"] = labels
    trace["mode"] = "markers+text"
    trace["textposition"] = "top center"
    trace["textfont"] = {"size": 9}


def _apply(frame: pd.DataFrame, spec: dict, result: dict) -> dict:
    column = spec.get("point_label")

    if not column:
        return result

    if column not in frame.columns:
        result.setdefault("warnings", []).append(f'Point labels: "{column}" is not a column in this data.')
        return result

    x_name, y_name = spec.get("x"), spec.get("y")
    z_name = spec.get("z")

    if x_name not in frame.columns or y_name not in frame.columns:
        result.setdefault("warnings", []).append("Point labels need the X and Y axes to be set.")
        return result

    x_all, y_all = _numbers(frame, x_name), _numbers(frame, y_name)
    z_all = _numbers(frame, z_name) if z_name in frame.columns else None
    names = _names(frame, column)

    valid_2d = np.isfinite(x_all) & np.isfinite(y_all) & (names != "")
    points_2d = np.column_stack([x_all[valid_2d], y_all[valid_2d]])
    names_2d = names[valid_2d]
    tree_2d = _PointIndex(points_2d) if len(points_2d) else None

    tree_3d = None
    names_3d = None

    if z_all is not None:
        valid_3d = valid_2d & np.isfinite(z_all)
        points_3d = np.column_stack([x_all[valid_3d], y_all[valid_3d], z_all[valid_3d]])
        names_3d = names[valid_3d]
        tree_3d = _PointIndex(points_3d) if len(points_3d) else None

    scale = max(1.0, float(np.nanmax(np.abs(points_2d)))) if len(points_2d) else 1.0
    tolerance = 1e-9 * scale

    figure = result.get("figure", {})
    traces = list(figure.get("data", []))

    for frame_item in figure.get("frames", []) or []:
        traces.extend(frame_item.get("data", []))

    labelled = 0
    unmatched = 0

    for trace in traces:
        if trace.get("type") not in POINT_TYPES or "markers" not in str(trace.get("mode", "markers")):
            continue

        xs = _as_array(trace.get("x"))
        ys = _as_array(trace.get("y"))

        if not len(xs) or len(xs) != len(ys):
            continue

        zs = _as_array(trace.get("z")) if trace.get("type") == "scatter3d" else None
        use_3d = tree_3d is not None and zs is not None and len(zs) == len(xs)

        if use_3d:
            query = np.column_stack([xs, ys, zs])
            tree, pool = tree_3d, names_3d
        else:
            query = np.column_stack([xs, ys])
            tree, pool = tree_2d, names_2d

        if tree is None:
            _style(trace, [""] * len(xs))
            unmatched += len(xs)
            continue

        labels = _label_for(tree.query_ball_point(query, r=tolerance), pool)
        _style(trace, labels)

        labelled += sum(1 for label in labels if label)
        unmatched += sum(1 for label in labels if not label)

    if labelled:
        result.setdefault("warnings", []).append(f"{labelled} points are labelled ({column}).")

    if unmatched:
        result.setdefault("warnings", []).append(f"{unmatched} points have no matching row, so they are not labelled.")

    return result


def apply_point_labels(frame: pd.DataFrame, spec: dict, result: dict) -> dict:
    """Adds the chosen label column to every point of the chart. Never raises: a problem becomes a warning."""
    try:
        return _apply(frame, spec, result)
    except Exception as error:
        result.setdefault("warnings", []).append(
            f"Point labels could not be added: {type(error).__name__}: {error}"
        )
        return result