import { geoFetch } from "./geoApi";

export type DrainageResult = {
  method: string;
  cell_m: number;
  threshold_cells: number;
  threshold_m2: number;
  outlet: { row: number; col: number; elevation: number; mode: "chosen" | "automatic" };
  catchment: { cells: number; area_m2: number; area_ha: number; mask: number[][] };
  streams: { count: number; length_m: number; segments: [[number, number], [number, number]][] };
  notes: string[];
};

export type DrainageInput = {
  z: (number | null)[][];
  cell_m: number;
  min_area_m2: number;
  outlet_row: number | null;
  outlet_col: number | null;
};

export function runDrainage(input: DrainageInput) {
  return geoFetch<DrainageResult>("/hydrology/drainage", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}