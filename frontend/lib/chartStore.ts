import { API_URL } from "./config";
import { authFetch, formatApiError } from "./authFetch";

export type LayerFormat = "grd" | "asc" | "dat" | "csv" | "json";

export type SavedLayer = {
  id: string;
  title: string;
  created_at?: string;
  metadata: { kind: "grid" | "points" | "figure"; format: LayerFormat; count?: number };
};

export type PointItem = { x: number; y: number; z: number | null; label: string };

export type FigureData = { data: unknown[]; layout: Record<string, unknown>; frames?: unknown[] };

export type SavePayload = {
  title: string;
  format: LayerFormat;
  grid?: { xs: number[]; ys: number[]; z: (number | null)[][] };
  points?: PointItem[];
  figure?: FigureData;
};

export type LoadedLayer =
  | { id: string; title: string; kind: "grid"; xs: number[]; ys: number[]; z: (number | null)[][] }
  | { id: string; title: string; kind: "points"; points: PointItem[] }
  | { id: string; title: string; kind: "figure"; figure: FigureData };

type Trace = {
  type?: string;
  name?: string;
  x?: unknown;
  y?: unknown;
  z?: unknown;
  customdata?: unknown;
  text?: unknown;
};

type EncodedArray = { dtype: string; bdata: string; shape?: string };

const READERS: Record<string, { size: number; read: (view: DataView, offset: number) => number }> = {
  f8: { size: 8, read: (view, offset) => view.getFloat64(offset, true) },
  f4: { size: 4, read: (view, offset) => view.getFloat32(offset, true) },
  i4: { size: 4, read: (view, offset) => view.getInt32(offset, true) },
  i2: { size: 2, read: (view, offset) => view.getInt16(offset, true) },
  u2: { size: 2, read: (view, offset) => view.getUint16(offset, true) },
  i1: { size: 1, read: (view, offset) => view.getInt8(offset) },
  u1: { size: 1, read: (view, offset) => view.getUint8(offset) },
};

/** Turns one of Plotly's binary-encoded arrays back into a plain list (or a grid). NaN becomes null. */
function decodeArray(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(decodeArray);

  if (value && typeof value === "object" && "bdata" in value) {
    const { dtype, bdata, shape } = value as EncodedArray;
    const reader = READERS[dtype];

    if (!reader) throw new Error(`This chart uses a data type (${dtype}) that cannot be saved yet.`);

    const bytes = Uint8Array.from(atob(bdata), (character) => character.charCodeAt(0));
    const view = new DataView(bytes.buffer);
    const flat: (number | null)[] = [];

    for (let offset = 0; offset < bytes.length; offset += reader.size) {
      const number = reader.read(view, offset);
      flat.push(Number.isFinite(number) ? number : null);
    }

    const parts = shape ? shape.split(",").map((part) => Number(part.trim())) : [];

    if (parts.length !== 2) return flat;

    const [rows, columns] = parts;
    const grid: (number | null)[][] = [];

    for (let row = 0; row < rows; row++) {
      grid.push(flat.slice(row * columns, (row + 1) * columns));
    }

    return grid;
  }

  return value;
}

/** Decodes every binary array anywhere inside a value, including figure frames and layouts. */
function decodeDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(decodeDeep);

  if (value && typeof value === "object") {
    if ("bdata" in value) return decodeArray(value);

    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, decodeDeep(item)]));
  }

  return value;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;

  try {
    response = await authFetch(`${API_URL}${path}`, init ?? {});
  } catch (error) {
    throw new Error(`Could not reach the analysis backend (${error instanceof Error ? error.message : "unknown error"}).`);
  }

  const body = await response.json().catch(() => null);

  if (!response.ok) throw new Error(formatApiError(body?.detail, "The request could not be completed."));

  return body as T;
}

export function listLayers() {
  return request<SavedLayer[]>("/charts/assets");
}

export function loadLayer(id: string) {
  return request<LoadedLayer>(`/charts/assets/${id}`);
}

export function saveLayer(payload: SavePayload) {
  return request<SavedLayer>("/charts/save", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function deleteLayer(id: string) {
  return request<{ deleted: boolean }>(`/charts/assets/${id}`, { method: "DELETE" });
}

export async function downloadLayer(id: string, fallbackName: string) {
  const response = await authFetch(`${API_URL}/charts/assets/${id}/raw`);

  if (!response.ok) throw new Error("Could not download this layer.");

  const disposition = response.headers.get("Content-Disposition") ?? "";
  const name = /filename="([^"]+)"/.exec(disposition)?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");

  link.href = url;
  link.download = name;
  link.click();

  // Give the browser a moment to start the download before the link is released.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Decodes the traces of a chart so the saved data holds plain values, not Plotly's binary encoding. */
function decodeTraces(data: unknown[]): Trace[] {
  return data.map((item) => {
    const trace = item as Record<string, unknown>;

    return {
      ...trace,
      x: decodeArray(trace.x),
      y: decodeArray(trace.y),
      z: decodeArray(trace.z),
      customdata: decodeArray(trace.customdata),
      text: trace.text,
    } as Trace;
  });
}

/**
 * Builds the save payload from the chart on screen.
 *  - Grid formats need a contour or surface chart.
 *  - Point formats take the points of any scatter-type trace. Blank Z stays blank.
 *    Labels (such as borehole IDs) are kept. 3D scatter points keep their Z.
 *  - JSON saves the whole chart, including its animation frames, so it reopens exactly as drawn.
 */
export function payloadFromFigure(
  data: unknown[],
  layout: Record<string, unknown>,
  title: string,
  format: LayerFormat,
  frames?: unknown[],
): SavePayload {
  if (format === "json") {
    const figure = decodeDeep({ data, layout, frames: frames ?? [] }) as FigureData;
    return { title, format, figure };
  }

  const traces = decodeTraces(data);

  if (format === "grd" || format === "asc") {
    const surface = traces.find(
      (trace) => (trace.type === "contour" || trace.type === "surface") && Array.isArray(trace.z),
    );

    if (!surface || !Array.isArray(surface.x) || !Array.isArray(surface.y) || !Array.isArray(surface.z)) {
      throw new Error("Grid formats need a contour or surface chart. Save this chart as JSON or points instead.");
    }

    return {
      title,
      format,
      grid: {
        xs: surface.x as number[],
        ys: surface.y as number[],
        z: surface.z as (number | null)[][],
      },
    };
  }

  const pointTraces = traces.filter(
    (trace) =>
      (trace.type === "scatter" || trace.type === "scatter3d") &&
      Array.isArray(trace.x) &&
      Array.isArray(trace.y) &&
      (trace.x as unknown[]).length > 0 &&
      !trace.name?.toLowerCase().includes("major"),
  );

  if (pointTraces.length === 0) {
    const summary = traces
      .map((trace) => `${trace.type ?? "?"} "${trace.name ?? ""}" (${Array.isArray(trace.x) ? trace.x.length : 0} points)`)
      .join("; ");
    throw new Error(`No points were found in this chart. It contains: ${summary}`);
  }

  const points: PointItem[] = pointTraces.flatMap((trace) => {
    const xs = trace.x as number[];
    const ys = trace.y as number[];

    // A 3D scatter keeps its height in z; a 2D scatter used for samples keeps it in customdata.
    const values = ((trace.type === "scatter3d" ? trace.z : trace.customdata) ?? []) as unknown[];
    const labels = (trace.text ?? []) as unknown[];

    return xs.map((x, index) => {
      const value = values[index];
      const label = labels[index];

      return {
        x,
        y: ys[index],
        z: typeof value === "number" && Number.isFinite(value) ? value : null,
        label: label === undefined || label === null ? "" : String(label),
      };
    });
  });

  return { title, format, points };
}

/** The Plotly traces that draw a loaded layer over the chart. Transparent, so the background shows through. */
export function overlayTraces(layer: LoadedLayer, dark: boolean): unknown[] {
  const colour = dark ? "#f4a261" : "#b5452a";

  if (layer.kind === "figure") {
    return layer.figure.data;
  }

  if (layer.kind === "grid") {
    return [
      {
        type: "contour",
        name: layer.title,
        x: layer.xs,
        y: layer.ys,
        z: layer.z,
        showscale: false,
        hoverinfo: "skip",
        showlegend: false,
        line: { color: colour, width: 1.4 },
        contours: { coloring: "lines", showlabels: true, labelfont: { size: 9, color: colour } },
      },
    ];
  }

  return [
    {
      type: "scatter",
      mode: "markers",
      name: layer.title,
      showlegend: false,
      x: layer.points.map((point) => point.x),
      y: layer.points.map((point) => point.y),
      text: layer.points.map((point) => point.label),
      customdata: layer.points.map((point) => point.z),
      hovertemplate: `%{text}<br>x=%{x}<br>y=%{y}<br>z=%{customdata}<extra>${layer.title}</extra>`,
      marker: { size: 7, symbol: "circle-open", color: colour, line: { width: 1.5, color: colour } },
    },
  ];
}
/**
 * The X and Y range of a chart's data, with a 2% margin, so layers share the same axes.
 * Returns null when the chart has no numeric X or Y values.
 */
export function figureExtent(data: unknown[]): { x: [number, number]; y: [number, number] } | null {
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;

  for (const item of data) {
    const trace = item as Record<string, unknown>;
    const xs = decodeArray(trace.x);
    const ys = decodeArray(trace.y);

    if (Array.isArray(xs)) {
      for (const value of xs) {
        if (typeof value === "number" && Number.isFinite(value)) {
          x0 = Math.min(x0, value);
          x1 = Math.max(x1, value);
        }
      }
    }

    if (Array.isArray(ys)) {
      for (const value of ys) {
        if (typeof value === "number" && Number.isFinite(value)) {
          y0 = Math.min(y0, value);
          y1 = Math.max(y1, value);
        }
      }
    }
  }

  if (!Number.isFinite(x0) || !Number.isFinite(y0)) return null;

  const padX = (x1 - x0) * 0.02 || 1;
  const padY = (y1 - y0) * 0.02 || 1;

  return {
    x: [x0 - padX, x1 + padX],
    y: [y0 - padY, y1 + padY],
  };
}
/** Downloads the chart in the chosen format without storing it in the library. */
export async function exportLayer(payload: SavePayload, filename: string) {
  const response = await authFetch(`${API_URL}/charts/export`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(formatApiError(body?.detail, "The file could not be exported."));
  }

  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");

  link.href = url;
  link.download = filename;
  link.click();

  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}