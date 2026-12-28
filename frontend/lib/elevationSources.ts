/* eslint-disable @typescript-eslint/no-explicit-any */

import { ION_TOKEN } from "./cesiumLoader";
import { sampleAsc, type AscGrid } from "./ascGrid";
import type { LonLatPoint, Sampler } from "./demGrid";
import { API_URL } from "./config";
import { authFetch, formatApiError } from "./authFetch";

export type SourceId = "world" | "ion" | "grid" | "flat";

export type SourceChoice =
  | { id: "world" }
  | { id: "ion"; assetId: number }
  | { id: "grid"; grid: AscGrid }
  | { id: "flat" };

export const SOURCE_OPTIONS: { id: SourceId; label: string; detail: string }[] = [
  {
    id: "world",
    label: "Cesium World Terrain",
    detail: "Global terrain from Cesium. Heights are converted to sea level (EGM96). Vertical error can be several metres on flat ground such as Kitwe. Needs a Cesium token.",
  },
  {
    id: "ion",
    label: "Cesium ion terrain asset",
    detail: "A terrain dataset you have uploaded to Cesium ion, such as your LiDAR or drone model. Heights are converted to sea level (EGM96). Quality equals that dataset. Needs a token and the asset ID.",
  },
  {
    id: "grid",
    label: "Uploaded elevation grid (.asc)",
    detail: "An ESRI ASCII grid from LiDAR, drone survey, Copernicus DEM or ALOS. Heights are read from the file as they are, with no conversion. Quality equals that dataset.",
  },
  {
    id: "flat",
    label: "Flat ellipsoid (test only)",
    detail: "Every height is 0 m on the ellipsoid, with no sea-level conversion. Use it only to check that the grid and 3D model work.",
  },
];

/**
 * Sets the viewer's terrain for the chosen source and returns a function
 * that gives the sea-level height at any list of points.
 */
export async function prepareSource(Cesium: any, viewer: any, choice: SourceChoice): Promise<Sampler> {
  if (choice.id === "grid") {
    const grid = choice.grid;
    return async (points: LonLatPoint[]) => points.map((p) => sampleAsc(grid, p.lon, p.lat));
  }

  viewer.terrainProvider = await terrainFor(Cesium, choice);

  return async (points: LonLatPoint[]) => {
    const positions = points.map((p) => Cesium.Cartographic.fromDegrees(p.lon, p.lat));
    const sampled: any[] = await viewer.scene.sampleHeightMostDetailed(positions);
    const ellipsoidal = sampled.map((s) => (typeof s.height === "number" ? s.height : null));

    // Flat test terrain has no geoid meaning, so it is not converted.
    if (choice.id === "flat") return ellipsoidal;
    return toSeaLevel(points, ellipsoidal);
  };
}

/** Sends ellipsoidal heights to the backend and returns EGM96 sea-level heights. */
async function toSeaLevel(points: LonLatPoint[], ellipsoidal: (number | null)[]): Promise<(number | null)[]> {
  const out: (number | null)[] = new Array(points.length).fill(null);
  const indexes: number[] = [];
  const body: number[][] = [];

  ellipsoidal.forEach((h, i) => {
    if (typeof h === "number" && Number.isFinite(h)) {
      indexes.push(i);
      body.push([points[i].lon, points[i].lat, h]);
    }
  });

  if (body.length === 0) return out;

  const response = await authFetch(`${API_URL}/dem/to-sea-level`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ points: body }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(formatApiError(data.detail, "Could not convert heights to sea level."));
  }

  (data.heights as number[]).forEach((h, k) => {
    out[indexes[k]] = h;
  });
  return out;
}

async function terrainFor(Cesium: any, choice: SourceChoice): Promise<any> {
  if (choice.id === "flat") return new Cesium.EllipsoidTerrainProvider();

  if (!ION_TOKEN) {
    throw new Error(
      "This source needs a Cesium token. Add NEXT_PUBLIC_CESIUM_ION_TOKEN to .env.local, or choose the uploaded grid or flat source.",
    );
  }

  if (choice.id === "ion") {
    if (!Number.isInteger(choice.assetId) || choice.assetId <= 0) {
      throw new Error("Enter a valid Cesium ion asset ID.");
    }
    try {
      return await Cesium.CesiumTerrainProvider.fromIonAssetId(choice.assetId);
    } catch {
      throw new Error(`Cesium ion asset ${choice.assetId} could not be loaded. Check the ID and that your token can access it.`);
    }
  }

  return Cesium.createWorldTerrainAsync();
}