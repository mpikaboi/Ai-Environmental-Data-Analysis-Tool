import { API_URL } from "./config";
import { authFetch, formatApiError } from "./authFetch";
import { exportLayer, payloadFromFigure, type LoadedLayer } from "./chartStore";

export type Gridding = "kriging" | "idw" | "linear";

export type GridModel = {
  xs: number[];
  ys: number[];
  z: (number | null)[][];
  checks?: Record<string, unknown>;
};

async function post(path: string, body: unknown): Promise<Response> {
  const response = await authFetch(`${API_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(formatApiError(data?.detail, "The model could not be built."));
  }

  return response;
}

function safeName(title: string) {
  return title.replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "terrain";
}

/** Grids scattered points on the server, with the same methods as the Analytics studio. */
export async function pointsToGrid(
  points: { x: number; y: number; z: number }[],
  gridding: Gridding,
  gridNodes: number,
): Promise<GridModel> {
  const response = await post("/geo3d/points-to-grid", { points, gridding, grid_nodes: gridNodes });
  return (await response.json()) as GridModel;
}

/**
 * The grid behind any saved chart:
 *  - a grid layer is used as it is,
 *  - a points layer is gridded on the server (rows without a Z value are left out),
 *  - a whole-chart file uses the contour or surface grid inside it.
 */
export async function gridFromLayer(layer: LoadedLayer, gridding: Gridding, gridNodes: number): Promise<GridModel> {
  if (layer.kind === "grid") {
    return { xs: layer.xs, ys: layer.ys, z: layer.z };
  }

  if (layer.kind === "points") {
    const usable = layer.points.flatMap((point) => (point.z === null ? [] : [{ x: point.x, y: point.y, z: point.z }]));

    if (usable.length < 3) {
      throw new Error("This points layer has fewer than three rows with a Z value, so it cannot form a surface.");
    }

    return pointsToGrid(usable, gridding, gridNodes);
  }

  const payload = payloadFromFigure(layer.figure.data, layer.figure.layout, layer.title, "grd");

  if (!payload.grid) {
    throw new Error("This chart has no grid. Only contour and surface charts can become a model.");
  }

  return { xs: payload.grid.xs, ys: payload.grid.ys, z: payload.grid.z };
}

/** Downloads the grid as a Wavefront OBJ mesh. Exaggeration 1 keeps true scale. */
export async function downloadObj(grid: GridModel, title: string, exaggeration = 1) {
  const response = await post("/geo3d/mesh", {
    xs: grid.xs,
    ys: grid.ys,
    z: grid.z,
    title,
    exaggeration,
  });

  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");

  link.href = url;
  link.download = `${safeName(title)}.obj`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Downloads the grid as an ESRI ASCII (.asc, square cells) or Surfer (.grd) file. */
export function downloadGrid(grid: GridModel, title: string, format: "asc" | "grd") {
  return exportLayer({ title, format, grid: { xs: grid.xs, ys: grid.ys, z: grid.z } }, `${safeName(title)}.${format}`);
}