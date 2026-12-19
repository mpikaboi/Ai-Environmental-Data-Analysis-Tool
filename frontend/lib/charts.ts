import { API_URL } from "./config";
import { authFetch, formatApiError } from "./authFetch";

export type FieldKind = "numeric" | "datetime" | "categorical" | "text" | "empty";

export type ChartType =
  | "histogram"
  | "scatter"
  | "line"
  | "bar"
  | "heatmap"
  | "box"
  | "contour"
  | "scatter3d"
  | "surface"
  | "mesh"
  | "animated_scatter"
  | "animated_3d"
  | "animated_surface";

export type Aggregate = "mean" | "median" | "sum" | "count" | "min" | "max";
export type Camera = "isometric" | "top" | "front" | "side";

export type SchemaField = {
  name: string;
  kind: FieldKind;
  missing: number;
  unique: number;
  sample: string[];
};

export type FilterSpec = { column: string; op: string; value: string };

export type ChartSpec = {
  chart: ChartType;
  x?: string;
  y?: string;
  z?: string;
  time?: string;
  colour?: string;
  size?: string;
  aggregate?: Aggregate;
  bins?: number;
  frames?: number;
  theme?: "light" | "dark";
  trendline?: boolean;
  camera?: Camera;
  colourscale?: string;
  contour_interval?: number;
  contour_min?: number;
  contour_max?: number;
  contour_fill?: boolean;
  contour_labels?: boolean;
  major_every?: number;
  point_label?: string;
  render_mode?: "points" | "surface";
  columns?: string[];
  row_start?: number;
  row_end?: number;
  filters?: FilterSpec[];
};

export type ChartResult = {
  sheet: string;
  figure: { data: unknown[]; layout: Record<string, unknown>; frames?: unknown[] };
  stats: Record<string, string | number | null>[];
  warnings: string[];
  rows_used: number;
  rows_total: number;
  frames?: number;
};

export type ScientificRender = {
  sheet: string;
  png: string;
  points: number;
  mode: string;
  renderer?: string;
  note?: string;
};

export type Recommendation = { level: "info" | "warning"; text: string };

export type Proposal = {
  sheet: string;
  spec: ChartSpec;
  reason: string;
  notes: string[];
  source: "ai" | "rules";
};

export type Interpretation = {
  sheet: string;
  text: string;
  source: "ai" | "rules";
  note?: string;
};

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

export function fetchSchema(fileId: string, sheet = "") {
  const query = new URLSearchParams({ file_id: fileId, sheet });
  return request<{ sheet: string; rows: number; fields: SchemaField[] }>(`/data/viz/schema?${query.toString()}`);
}

export function buildChart(fileId: string, sheet: string, spec: ChartSpec) {
  return request<ChartResult>("/data/viz/chart", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ file_id: fileId, sheet, spec }),
  });
}

export function renderScientific(fileId: string, sheet: string, spec: ChartSpec) {
  return request<ScientificRender>("/data/viz/render3d", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ file_id: fileId, sheet, spec }),
  });
}

export function fetchRecommendations(fileId: string, sheet = "") {
  const query = new URLSearchParams({ file_id: fileId, sheet });
  return request<{ sheet: string; rows: number; recommendations: Recommendation[] }>(
    `/data/viz/recommendations?${query.toString()}`,
  );
}

export function assistChart(fileId: string, sheet: string, question: string) {
  return request<Proposal>("/data/viz/assist", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ file_id: fileId, sheet, question }),
  });
}

export function interpretChart(fileId: string, sheet: string, spec: ChartSpec, question: string) {
  return request<Interpretation>("/data/viz/interpret", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ file_id: fileId, sheet, spec, question }),
  });
}