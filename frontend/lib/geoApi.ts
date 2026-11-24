import { API_URL } from "./config";
import { getSupabase } from "./supabase";

export type FormulaInput = {
  name: string;
  label: string;
  unit: string;
  default: number | null;
};

export type Formula = {
  id: string;
  name: string;
  category: string;
  expression: string;
  output_name: string;
  output_unit: string;
  inputs: FormulaInput[];
  description: string;
  reference: string;
};

export type EvalResult = {
  formula_id: string | null;
  output_name: string;
  output_unit: string;
  result: number;
  inputs: Record<string, number>;
  expression: string;
};

export type KmlAttributeStat = {
  column: string;
  count: number;
  mean: number;
  std: number | null;
  min: number;
  max: number;
};

export type KmlResult = {
  name: string;
  filename: string;
  placemark_count: number;
  feature_counts: Record<string, number>;
  bbox: [number, number, number, number] | null;
  total_line_length_m: number;
  total_polygon_area_m2: number;
  geojson: { type: "FeatureCollection"; features: unknown[] };
  attributes: {
    columns: string[];
    row_count: number;
    numeric_summary: KmlAttributeStat[];
    rows_preview: Record<string, string>[];
  };
  warnings: string[];
  text_summary: string;
};

export async function geoFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { data } = await getSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Your session has expired. Please sign in again.");

  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.headers as Record<string, string>) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof body.detail === "string" ? body.detail : `Request failed (${res.status})`);
  }
  return body as T;
}
