/* eslint-disable @typescript-eslint/no-explicit-any */

import { ION_TOKEN } from "./cesiumLoader";
import { sampleAsc, type AscGrid } from "./ascGrid";
import type { LonLatPoint, Sampler } from "./demGrid";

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
    detail: "Global terrain from Cesium. Quick to use, but vertical error can be several metres on flat ground such as Kitwe. Needs a Cesium token.",
  },
  {
    id: "ion",
    label: "Cesium ion terrain asset",
    detail: "A terrain dataset you have uploaded to Cesium ion, such as your LiDAR or drone model. Quality equals that dataset. Needs a token and the asset ID.",
  },
  {
    id: "grid",
    label: "Uploaded elevation grid (.asc)",
    detail: "An ESRI ASCII grid from LiDAR, drone survey, Copernicus DEM or ALOS. Quality equals that dataset. Heights are read from the file, not from Cesium.",
  },
  {
    id: "flat",
    label: "Flat ellipsoid (test only)",
    detail: "Every height is 0 m. Use it only to check that the grid and 3D model work.",
  },
];

/**
 * Sets the viewer's terrain for the chosen source and returns a function
 * that gives the height at any list of points.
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
    return sampled.map((s) => (typeof s.height === "number" ? s.height : null));
  };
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