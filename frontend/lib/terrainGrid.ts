/* eslint-disable @typescript-eslint/no-explicit-any */

export type TerrainGrid = {
  z: number[][];
  cellM: number;
  cols: number;
  rows: number;
  west: number;
  east: number;
  south: number;
  north: number;
};

export const MAX_GRID_POINTS = 4_000_000;

/**
 * Samples Cesium terrain on a regular grid over the bounding box of the boundary.
 * boundaryLonLat: [longitude, latitude] corners. spacingM: spacing in metres.
 */
export async function sampleTerrainGrid(
  Cesium: any,
  viewer: any,
  boundaryLonLat: [number, number][],
  spacingM: number,
): Promise<TerrainGrid> {
  if (boundaryLonLat.length < 3) throw new Error("Draw a boundary with at least three corners first.");
  if (!(spacingM > 0)) throw new Error("The spacing must be greater than zero.");

  const west = Math.min(...boundaryLonLat.map((p) => p[0]));
  const east = Math.max(...boundaryLonLat.map((p) => p[0]));
  const south = Math.min(...boundaryLonLat.map((p) => p[1]));
  const north = Math.max(...boundaryLonLat.map((p) => p[1]));

  const midLat = (south + north) / 2;
  const metresPerDegLon = 111320 * Math.cos((midLat * Math.PI) / 180);
  const metresPerDegLat = 110540;

  const cols = Math.max(3, Math.ceil(((east - west) * metresPerDegLon) / spacingM) + 1);
  const rows = Math.max(3, Math.ceil(((north - south) * metresPerDegLat) / spacingM) + 1);

  if (cols * rows > MAX_GRID_POINTS) {
    throw new Error(
      `This grid would have ${(cols * rows).toLocaleString()} points (limit ${MAX_GRID_POINTS.toLocaleString()}). Increase the spacing.`,
    );
  }

  const positions: any[] = [];
  for (let r = 0; r < rows; r++) {
    const lat = south + (r / (rows - 1)) * (north - south);
    for (let c = 0; c < cols; c++) {
      const lon = west + (c / (cols - 1)) * (east - west);
      positions.push(Cesium.Cartographic.fromDegrees(lon, lat));
    }
  }

  const sampled: any[] = await viewer.scene.sampleHeightMostDetailed(positions);

  const z: number[][] = [];
  for (let r = 0; r < rows; r++) {
    const row: number[] = [];
    for (let c = 0; c < cols; c++) {
      row.push(sampled[r * cols + c]?.height ?? 0);
    }
    z.push(row);
  }

  return { z, cellM: spacingM, cols, rows, west, east, south, north };
}