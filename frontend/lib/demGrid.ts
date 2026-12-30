/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Digital elevation grid for a drawn boundary.
 * Distances come from Cesium's geodesic maths. Heights come from the chosen sampler.
 */

export type LonLat = [number, number];
export type LonLatPoint = { lon: number; lat: number };
/** Returns one height per point, or null where the source has no data. */
export type Sampler = (points: LonLatPoint[]) => Promise<(number | null)[]>;

export const SPACING_OPTIONS = [1, 2, 5, 10, 15, 20, 30];
export const MAX_GRID_NODES = 1_000_000;
const SAMPLE_BATCH = 1000;
const MIN_VALID_M = -500;
const MAX_VALID_M = 9000;
const EARTH_RADIUS_M = 6371008.8;

export type GridPoint = {
  row: number;
  col: number;
  lon: number;
  lat: number;
  easting: number;
  northing: number;
  elevation: number;
};

export type DemGrid = {
  spacing: number;
  cols: number;
  rows: number;
  xDistances: number[];
  yDistances: number[];
  elevations: (number | null)[][];
  points: GridPoint[];
  measuredSpacingM: number;
  perimeterM: number;
  areaM2: number;
  minElevation: number | null;
  maxElevation: number | null;
  meanElevation: number | null;
};

type Layout = {
  kx: number;
  ky: number;
  xy: [number, number][];
  minX: number;
  minY: number;
  cols: number;
  rows: number;
};

/**
 * Smallest and largest value in a list, found with a loop.
 * Math.min(...list) fails on large lists because every value becomes a function argument.
 */
function minMax(values: number[]): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  for (const value of values) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return { min, max };
}

function gridLayout(ring: LonLat[], spacing: number): Layout {
  const lat0 = ring.reduce((sum, p) => sum + p[1], 0) / ring.length;
  const ky = (Math.PI / 180) * EARTH_RADIUS_M;
  const kx = Math.cos((lat0 * Math.PI) / 180) * ky;
  const xy = ring.map(([lon, lat]) => [lon * kx, lat * ky] as [number, number]);

  const xs = xy.map((p) => p[0]);
  const ys = xy.map((p) => p[1]);
  const xRange = minMax(xs);
  const yRange = minMax(ys);
  const minX = xRange.min;
  const minY = yRange.min;
  const cols = Math.floor((xRange.max - minX) / spacing) + 1;
  const rows = Math.floor((yRange.max - minY) / spacing) + 1;

  return { kx, ky, xy, minX, minY, cols, rows };
}

export function countGridNodes(ring: LonLat[], spacing: number): number {
  if (ring.length < 3) return 0;
  const { cols, rows } = gridLayout(ring, spacing);
  return cols * rows;
}

export function ringAreaM2(ring: LonLat[]): number {
  if (ring.length < 3) return 0;
  const { xy } = gridLayout(ring, 1);
  let sum = 0;
  for (let i = 0; i < xy.length; i++) {
    const [x1, y1] = xy[i];
    const [x2, y2] = xy[(i + 1) % xy.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
}

function geodesicM(Cesium: any, lon1: number, lat1: number, lon2: number, lat2: number): number {
  return new Cesium.EllipsoidGeodesic(
    Cesium.Cartographic.fromDegrees(lon1, lat1),
    Cesium.Cartographic.fromDegrees(lon2, lat2),
  ).surfaceDistance;
}

export function ringPerimeterM(Cesium: any, ring: LonLat[]): number {
  let total = 0;
  for (let i = 0; i < ring.length; i++) {
    const [lon1, lat1] = ring[i];
    const [lon2, lat2] = ring[(i + 1) % ring.length];
    total += geodesicM(Cesium, lon1, lat1, lon2, lat2);
  }
  return total;
}

function pointInRing(x: number, y: number, ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export async function generateDemGrid(
  Cesium: any,
  ring: LonLat[],
  spacing: number,
  sampler: Sampler,
  onProgress: (done: number, total: number) => void,
  isCancelled: () => boolean,
): Promise<DemGrid> {
  const { kx, ky, xy, minX, minY, cols, rows } = gridLayout(ring, spacing);

  if (cols * rows > MAX_GRID_NODES) {
    throw new Error(
      `This grid would have ${(cols * rows).toLocaleString()} points; the limit is ${MAX_GRID_NODES.toLocaleString()}. Choose a larger spacing or draw a smaller boundary.`,
    );
  }

  const lonAt = (col: number) => (minX + col * spacing) / kx;
  const latAt = (row: number) => (minY + row * spacing) / ky;

  const xDistances = [0];
  for (let c = 1; c < cols; c++) {
    xDistances.push(xDistances[c - 1] + geodesicM(Cesium, lonAt(c - 1), latAt(0), lonAt(c), latAt(0)));
  }

  const yDistances = [0];
  for (let r = 1; r < rows; r++) {
    yDistances.push(yDistances[r - 1] + geodesicM(Cesium, lonAt(0), latAt(r - 1), lonAt(0), latAt(r)));
  }

  const measuredSpacingM =
    cols > 1 ? xDistances[cols - 1] / (cols - 1) : rows > 1 ? yDistances[rows - 1] / (rows - 1) : 0;

  const pending: { row: number; col: number }[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (pointInRing(minX + c * spacing, minY + r * spacing, xy)) pending.push({ row: r, col: c });
    }
  }

  const elevations: (number | null)[][] = Array.from({ length: rows }, () =>
    new Array<number | null>(cols).fill(null),
  );

  for (let start = 0; start < pending.length; start += SAMPLE_BATCH) {
    if (isCancelled()) throw new Error("Cancelled");

    const batch = pending.slice(start, start + SAMPLE_BATCH);
    const heights = await sampler(batch.map((item) => ({ lon: lonAt(item.col), lat: latAt(item.row) })));

    batch.forEach((item, i) => {
      const h = heights[i];
      const valid = h !== null && h !== undefined && Number.isFinite(h) && h >= MIN_VALID_M && h <= MAX_VALID_M;
      elevations[item.row][item.col] = valid ? h : null;
    });

    onProgress(Math.min(start + SAMPLE_BATCH, pending.length), pending.length);
  }

  if (!elevations.some((row) => row.some((value) => value !== null))) {
    throw new Error(
      "No valid heights were found inside the boundary. Check the elevation source and that the boundary lies within its data.",
    );
  }

  const points: GridPoint[] = [];
  for (const item of pending) {
    const elevation = elevations[item.row][item.col];
    if (elevation === null) continue;

    points.push({
      row: item.row,
      col: item.col,
      lon: lonAt(item.col),
      lat: latAt(item.row),
      easting: xDistances[item.col],
      northing: yDistances[item.row],
      elevation,
    });
  }

  // Loops, not Math.min(...values), so the grid can hold any number of points.
  const values = points.map((p) => p.elevation);
  let sum = 0;
  for (const value of values) sum += value;
  const range = values.length ? minMax(values) : null;

  return {
    spacing,
    cols,
    rows,
    xDistances,
    yDistances,
    elevations,
    points,
    measuredSpacingM,
    perimeterM: ringPerimeterM(Cesium, ring),
    areaM2: ringAreaM2(ring),
    minElevation: range ? range.min : null,
    maxElevation: range ? range.max : null,
    meanElevation: values.length ? sum / values.length : null,
  };
}