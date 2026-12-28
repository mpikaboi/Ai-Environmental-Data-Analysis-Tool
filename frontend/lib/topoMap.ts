import { geoFetch } from "./geoApi";

export type TopoContour = { level: number; major: boolean; points: [number, number][] };

export type TopoResult = {
  hillshade: (number | null)[][];
  contours: TopoContour[];
  contour_interval_m: number;
  major_every: number;
  min_m: number;
  max_m: number;
  relief_m: number;
  cell_m: number;
};

export function runTopographic(z: (number | null)[][], cellM: number) {
  return geoFetch<TopoResult>("/terrain/topographic", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ z, cell_m: cellM }),
  });
}

/** Converts [col, row] grid positions (fractional allowed) into [east, north] metres. */
export function toMetres(points: [number, number][], xDistances: number[], yDistances: number[]): [number, number][] {
  const at = (table: number[], index: number) => {
    const i = Math.min(Math.max(Math.floor(index), 0), table.length - 1);
    const j = Math.min(i + 1, table.length - 1);
    const t = index - i;
    return table[i] + (table[j] - table[i]) * t;
  };

  return points.map(([col, row]) => [at(xDistances, col), at(yDistances, row)] as [number, number]);
}