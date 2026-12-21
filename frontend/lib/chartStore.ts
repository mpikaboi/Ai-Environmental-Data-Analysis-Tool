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

export type SavePayload = {
  title: string;
  format: LayerFormat;
  grid?: { xs: number[]; ys: number[]; z: (number | null)[][] };
  points?: PointItem[];
  figure?: { data: unknown[]; layout: Record<string, unknown> };
};

export type LoadedLayer =
  | { id: string; title: string; kind: "grid"; xs: number[]; ys: number[]; z: (number | null)[][] }
  | { id: string; title: string; kind: "points"; points: PointItem[] }
  | { id: string; title: string; kind: "figure"; figure: { data: unknown[]; layout: Record<string, unknown> } };

type Trace = {
  type?: string;
  name?: string;
  mode?: string;
  x?: unknown[];
  y?: unknown[];
  z?: (number | null)[][];
  customdata?: unknown[];
  text?: unknown[];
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

/** Turns Plotly's binary-encoded arrays back into plain lists. NaN becomes null. */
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
  URL.revokeObjectURL(url);
}

/** Decodes every trace so the saved data holds plain values, not Plotly's binary encoding. */
function decodeTraces(data: unknown[]): Trace[] {
  return data.map((item) => {
    const trace = item as Record<string, unknown>;

    return {
      ...trace,
      x: decodeArray(trace.x) as unknown[] | undefined,
      y: decodeArray(trace.y) as unknown[] | undefined,
      z: decodeArray(trace.z) as (number | null)[][] | undefined,
      customdata: decodeArray(trace.customdata) as unknown[] | undefined,
      text: trace.text as unknown[] | undefined,
    } as Trace;
  });
}

/**
 * Builds the save payload from the chart on screen.
 *  - Grid formats need a contour or surface chart.
 *  - Point formats take the points of any scatter-type trace. Blank Z stays blank.
 *    Labels (such as borehole IDs) are kept.
 *  - JSON saves the whole chart, so any chart type can be reopened exactly as drawn.
 */
export function payloadFromFigure(
  data: unknown[],
  layout: Record<string, unknown>,
  title: string,
  format: LayerFormat,
): SavePayload {
  if (format === "json") {
    return { title, format, figure: { data: decodeTraces(data), layout } };
  }

  const traces = decodeTraces(data);

  if (format === "grd" || format === "asc") {
    const surface = traces.find((trace) => (trace.type === "contour" || trace.type === "surface") && Array.isArray(trace.z));

    if (!surface?.x || !surface.y || !surface.z) {
      throw new Error("Grid formats need a contour or surface chart. Save this chart as JSON or points instead.");
    }

    return {
      title,
      format,
      grid: { xs: surface.x as number[], ys: surface.y as number[], z: surface.z },
    };
  }

  const pointTraces = traces.filter(
    (trace) =>
      (trace.type === "scatter" || trace.type === "scatter3d") &&
      Array.isArray(trace.x) &&
      Array.isArray(trace.y) &&
      trace.x.length > 0 &&
      !trace.name?.toLowerCase().includes("major"),
  );

  if (pointTraces.length === 0) {
    const summary = traces
      .map((trace) => `${trace.type ?? "?"} "${trace.name ?? ""}" (${trace.x?.length ?? 0} points)`)
      .join("; ");
    throw new Error(`No points were found in this chart. It contains: ${summary}`);
  }

  const points: PointItem[] = pointTraces.flatMap((trace) => {
    const xs = trace.x as number[];
    const ys = trace.y as number[];
    const values = (trace.customdata ?? []) as unknown[];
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