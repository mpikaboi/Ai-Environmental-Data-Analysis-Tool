"""
3D model export. A terrain grid becomes a Wavefront OBJ mesh: plain text that opens in Blender,
MeshLab, QGIS, ArcGIS and Cesium ion. Coordinates are written relative to the grid's minimum
so the numbers stay small. The origin is recorded in the file header.
"""

from __future__ import annotations

import numpy as np


class ModelError(ValueError):
    """The grid cannot be turned into a model. The message is safe to show the user."""


def grid_to_obj(xs, ys, z, title: str = "terrain", exaggeration: float = 1.0) -> bytes:
    x = np.asarray(xs, dtype=float)
    y = np.asarray(ys, dtype=float)
    values = np.array(
        [[np.nan if value is None else float(value) for value in row] for row in z],
        dtype=float,
    )

    if values.ndim != 2 or values.shape != (y.size, x.size):
        raise ModelError("The grid size does not match the X and Y values.")
    if x.size < 2 or y.size < 2:
        raise ModelError("At least a 2 × 2 grid is needed to build a model.")

    finite = np.isfinite(values)

    if not finite.any():
        raise ModelError("The grid has no values to build a model from.")

    x0 = float(x.min())
    y0 = float(y.min())
    z0 = float(np.nanmin(values))

    lines = [
        f"# {title}",
        f"# Origin (subtract from coordinates): X={x0:.3f} Y={y0:.3f} Z={z0:.3f}",
        f"# Vertical exaggeration: {exaggeration}",
        "o terrain",
    ]

    # Vertex numbers start at 1 in OBJ. Blank cells get no vertex and no faces.
    index = np.zeros(values.shape, dtype=np.int64)
    count = 0

    for row in range(values.shape[0]):
        for col in range(values.shape[1]):
            if finite[row, col]:
                count += 1
                index[row, col] = count
                height = (values[row, col] - z0) * exaggeration
                lines.append(f"v {x[col] - x0:.4f} {y[row] - y0:.4f} {height:.4f}")

    # Two triangles per cell, wound so the surface normal points up.
    for row in range(values.shape[0] - 1):
        for col in range(values.shape[1] - 1):
            a = index[row, col]
            b = index[row, col + 1]
            d = index[row + 1, col]
            e = index[row + 1, col + 1]

            if a and b and d and e:
                lines.append(f"f {a} {b} {d}")
                lines.append(f"f {b} {e} {d}")

    return ("\n".join(lines) + "\n").encode("ascii")