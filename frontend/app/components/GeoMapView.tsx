"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { dangerButton } from "./viewKit";
import { LocationSearch, type PlaceResult } from "./LocationSearch";
import { ION_TOKEN, loadCesium } from "../../lib/cesiumLoader";
import { DemGridView, type SharedKmlLayer } from "./DemGridView";
import { FilesSideModal } from "./FilesSideModal";
import {
  GLOBE_ACCEPT,
  checkGlobeFile,
  loadGlobeSource,
  saveGlobeFileToLibrary,
} from "../../lib/geoFiles";

const SECTION_SAMPLES = 120;
const EARTH_RADIUS_M = 6371008.8;
const ACCENT = "#00f0c0";

type Tool = "none" | "coords" | "distance" | "area" | "section";
type BaseKey = "satellite" | "streets";
type DataLayer = SharedKmlLayer;
type Readout = { title: string; lines: string[] } | null;
type Profile = { distances: number[]; heights: number[] } | null;

const TOOLS: { id: Exclude<Tool, "none">; label: string; hint: string }[] = [
  { id: "coords", label: "Coordinates", hint: "Click the globe to read latitude, longitude and height, and place a label." },
  { id: "distance", label: "Distance", hint: "Click points along a path. Press Finish or double-click to complete." },
  { id: "area", label: "Area", hint: "Click the corners of an area. Press Finish or double-click to close it." },
  { id: "section", label: "Section", hint: "Click points along a line, then Finish to draw the elevation profile." },
];

const BASE_LAYERS: Record<BaseKey, { label: string; url: string; credit: string }> = {
  satellite: {
    label: "Satellite",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    credit: "Tiles © Esri",
  },
  streets: {
    label: "Streets",
    url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    credit: "© OpenStreetMap contributors",
  },
};

const smallLabel: CSSProperties = {
  color: "var(--muted)",
  fontSize: 9,
  letterSpacing: 1.3,
  textTransform: "uppercase",
};

const smallButton: CSSProperties = { fontSize: 12, padding: "5px 10px" };
const hintText: CSSProperties = { margin: 0, fontSize: 12, color: "var(--muted)" };
const divider: CSSProperties = { width: 1, height: 22, background: "var(--border)" };
const card: CSSProperties = {
  border: "1px solid var(--border)",
  borderRadius: 12,
  padding: 12,
  display: "grid",
  gap: 6,
  fontSize: 12,
};

const sideMenu: CSSProperties = {
  position: "absolute",
  top: "100%",
  left: 0,
  zIndex: 30,
  minWidth: 240,
  display: "grid",
  gap: 4,
  padding: 6,
  borderRadius: 12,
  border: "1px solid var(--border)",
  boxShadow: "var(--modal-shadow)",
  background: "var(--surface)",
};

function formatDistance(metres: number) {
  return metres >= 1000 ? `${(metres / 1000).toFixed(3)} km` : `${metres.toFixed(1)} m`;
}

function formatArea(m2: number) {
  if (m2 >= 1e6) return `${(m2 / 1e6).toFixed(3)} km²`;
  if (m2 >= 1e4) return `${(m2 / 1e4).toFixed(2)} ha`;
  return `${m2.toFixed(1)} m²`;
}

/** Area of a polygon from its corners. Accurate for areas up to a few square kilometres. */
function polygonAreaM2(lonLat: [number, number][]) {
  if (lonLat.length < 3) return 0;

  const lat0 = lonLat.reduce((sum, point) => sum + point[1], 0) / lonLat.length;
  const perDegree = (Math.PI / 180) * EARTH_RADIUS_M;
  const kx = Math.cos((lat0 * Math.PI) / 180) * perDegree;
  const ky = perDegree;
  const projected = lonLat.map(([lon, lat]) => [lon * kx, lat * ky] as [number, number]);

  let sum = 0;

  for (let i = 0; i < projected.length; i++) {
    const [x1, y1] = projected[i];
    const [x2, y2] = projected[(i + 1) % projected.length];
    sum += x1 * y2 - x2 * y1;
  }

  return Math.abs(sum) / 2;
}

function toDegrees(Cesium: any, cartesian: any) {
  const c = Cesium.Cartographic.fromCartesian(cartesian);
  return {
    lat: Cesium.Math.toDegrees(c.latitude),
    lon: Cesium.Math.toDegrees(c.longitude),
    h: c.height ?? 0,
  };
}

function lonLatOf(Cesium: any, points: any[]): [number, number][] {
  return points.map((point) => {
    const d = toDegrees(Cesium, point);
    return [d.lon, d.lat] as [number, number];
  });
}

/** Removes repeated clicks on the same spot (a double-click places the point twice). */
function dedupe(Cesium: any, points: any[]) {
  return points.filter((point, i) => i === 0 || Cesium.Cartesian3.distance(points[i - 1], point) > 0.5);
}

/** Length along the surface of the globe, following each leg of the path. */
function geodesicLength(Cesium: any, points: any[]) {
  let total = 0;

  for (let i = 0; i < points.length - 1; i++) {
    const geodesic = new Cesium.EllipsoidGeodesic(
      Cesium.Cartographic.fromCartesian(points[i]),
      Cesium.Cartographic.fromCartesian(points[i + 1]),
    );
    total += geodesic.surfaceDistance;
  }

  return total;
}

/** Samples the terrain evenly along the drawn path. */
async function buildProfile(Cesium: any, viewer: any, points: any[]) {
  const legs: { geodesic: any; length: number }[] = [];
  let total = 0;

  for (let i = 0; i < points.length - 1; i++) {
    const geodesic = new Cesium.EllipsoidGeodesic(
      Cesium.Cartographic.fromCartesian(points[i]),
      Cesium.Cartographic.fromCartesian(points[i + 1]),
    );
    legs.push({ geodesic, length: geodesic.surfaceDistance });
    total += geodesic.surfaceDistance;
  }

  const samples: any[] = [];
  const distances: number[] = [];

  for (let k = 0; k <= SECTION_SAMPLES; k++) {
    const target = (total * k) / SECTION_SAMPLES;
    let acc = 0;
    let leg = legs[legs.length - 1];
    let fraction = 1;

    for (const item of legs) {
      if (target <= acc + item.length) {
        leg = item;
        fraction = item.length ? (target - acc) / item.length : 0;
        break;
      }
      acc += item.length;
    }

    samples.push(leg.geodesic.interpolateUsingFraction(fraction, new Cesium.Cartographic()));
    distances.push(target);
  }

  const sampled = await viewer.scene.sampleHeightMostDetailed(samples);
  const heights = sampled.map((point: any) => point.height ?? 0);

  return { distances, heights };
}

/** The elevation profile drawn as a simple line chart. */
function ProfileChart({ profile }: { profile: NonNullable<Profile> }) {
  const width = 640;
  const height = 200;
  const pad = 40;
  const { distances, heights } = profile;

  let low = Math.min(...heights);
  let high = Math.max(...heights);
  if (high - low < 1) {
    low -= 0.5;
    high += 0.5;
  }

  const maxDistance = distances[distances.length - 1] || 1;
  const x = (d: number) => pad + (d / maxDistance) * (width - pad * 2);
  const y = (v: number) => height - pad - ((v - low) / (high - low)) * (height - pad * 2);
  const line = distances.map((d, i) => `${x(d)},${y(heights[i])}`).join(" ");

  return (
    <svg viewBox={`0 0 ${width} ${height}`} width="100%" role="img" aria-label="Elevation profile">
      <line x1={pad} y1={height - pad} x2={width - pad} y2={height - pad} stroke="currentColor" opacity={0.35} />
      <line x1={pad} y1={pad} x2={pad} y2={height - pad} stroke="currentColor" opacity={0.35} />
      <polyline points={line} fill="none" stroke={ACCENT} strokeWidth={2} />
      <text x={pad} y={height - 12} fontSize="11" fill="currentColor">0 km</text>
      <text x={width - pad} y={height - 12} fontSize="11" textAnchor="end" fill="currentColor">
        {(maxDistance / 1000).toFixed(2)} km
      </text>
      <text x={6} y={pad + 4} fontSize="11" fill="currentColor">{high.toFixed(1)} m</text>
      <text x={6} y={height - pad} fontSize="11" fill="currentColor">{low.toFixed(1)} m</text>
    </svg>
  );
}

/** Attach: hover to open the menu, with Upload from device and Load from files. */
function AttachMenu({
  disabled,
  onDevice,
  onFiles,
}: {
  disabled: boolean;
  onDevice: () => void;
  onFiles: () => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div style={{ position: "relative" }} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        className="secondary-button"
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((value) => !value)}
        style={smallButton}
      >
        Attach
      </button>

      {open && (
        <div role="menu" style={sideMenu}>
          <button
            type="button"
            role="menuitem"
            className="add-menu-item"
            onClick={() => {
              setOpen(false);
              onDevice();
            }}
          >
            <strong>Upload from device</strong>
            <small>Save to your files and show on the globe</small>
          </button>

          <button
            type="button"
            role="menuitem"
            className="add-menu-item"
            onClick={() => {
              setOpen(false);
              onFiles();
            }}
          >
            <strong>Load from files</strong>
            <small>Open your saved KML, KMZ, GeoJSON and CSV files</small>
          </button>
        </div>
      )}
    </div>
  );
}

export function GeoMapView({ onSendToChat }: { onSendToChat?: (file: File) => void }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const viewerRef = useRef<any>(null);
  const cesiumRef = useRef<any>(null);
  const pointsRef = useRef<any[]>([]);
  const draftRef = useRef<any[]>([]);
  const measureRef = useRef<any[]>([]);
  const searchPinRef = useRef<any>(null);

  const [ready, setReady] = useState(false);
  const [base, setBase] = useState<BaseKey>("satellite");
  const [tool, setTool] = useState<Tool>("none");
  const [layers, setLayers] = useState<DataLayer[]>([]);
  const [busy, setBusy] = useState(false);
  const [filesOpen, setFilesOpen] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Readout>(null);
  const [profile, setProfile] = useState<Profile>(null);
  const [pointCount, setPointCount] = useState(0);

  // Create the globe once, on the client only.
  useEffect(() => {
    let cancelled = false;

    (async () => {
      const Cesium = await loadCesium();
      if (cancelled || !hostRef.current) return;

      const viewer = new Cesium.Viewer(hostRef.current, {
        baseLayer: false,
        baseLayerPicker: false,
        geocoder: false,
        animation: false,
        timeline: false,
        navigationHelpButton: false,
        infoBox: true,
        selectionIndicator: true,
      });

      if (ION_TOKEN) {
        try {
          viewer.terrainProvider = await Cesium.createWorldTerrainAsync();
        } catch {
          /* the globe keeps flat terrain if the token cannot load world terrain */
        }
      }

      if (cancelled) {
        viewer.destroy();
        return;
      }

      cesiumRef.current = Cesium;
      viewerRef.current = viewer;
      setReady(true);
    })().catch((failure) => {
      setError(failure instanceof Error ? failure.message : "The globe could not be loaded.");
    });

    return () => {
      cancelled = true;
      viewerRef.current?.destroy();
      viewerRef.current = null;
      cesiumRef.current = null;
    };
  }, []);

  // Apply the chosen base map whenever it changes.
  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!ready || !viewer || !Cesium) return;

    const choice = BASE_LAYERS[base];
    viewer.imageryLayers.removeAll();
    viewer.imageryLayers.addImageryProvider(
      new Cesium.UrlTemplateImageryProvider({ url: choice.url, maximumLevel: 19, credit: choice.credit }),
    );
  }, [base, ready]);

  // Clicks on the globe, for the active tool.
  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!ready || !viewer || !Cesium || tool === "none") return;

    const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
    handler.setInputAction((event: any) => handleClick(event.position), Cesium.ScreenSpaceEventType.LEFT_CLICK);
    handler.setInputAction(() => finishMeasure(), Cesium.ScreenSpaceEventType.LEFT_DOUBLE_CLICK);

    return () => handler.destroy();
  }, [ready, tool]);

  function pickPoint(position: any) {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    const scene = viewer.scene;

    // With real terrain, intersect the click ray with the terrain surface.
    if (!(scene.terrainProvider instanceof Cesium.EllipsoidTerrainProvider)) {
      const ray = viewer.camera.getPickRay(position);
      const hit = scene.globe.pick(ray, scene);
      if (hit) return hit;
    }

    // Flat globe: intersect the click ray with the ellipsoid. Exact at any zoom.
    return viewer.camera.pickEllipsoid(position, scene.globe.ellipsoid);
  }

  function removeEntities(list: any[]) {
    const viewer = viewerRef.current;
    list.forEach((entity) => viewer?.entities.remove(entity));
  }

  function clearDraft() {
    removeEntities(draftRef.current);
    draftRef.current = [];
    pointsRef.current = [];
    setPointCount(0);
  }

  /** Redraws the points and line (or area) being measured. */
  function drawDraft() {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!viewer || !Cesium) return;

    removeEntities(draftRef.current);

    const points = pointsRef.current;
    const colour = Cesium.Color.fromCssColorString(ACCENT);

    const created: any[] = points.map((point) =>
      viewer.entities.add({
        position: point,
        point: {
          pixelSize: 8,
          color: colour,
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 1,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
      }),
    );

    if (tool === "area" && points.length >= 3) {
      created.push(
        viewer.entities.add({
          polygon: {
            hierarchy: new Cesium.PolygonHierarchy(points),
            material: colour.withAlpha(0.25),
            outline: true,
            outlineColor: colour,
          },
        }),
      );
    } else if (points.length >= 2) {
      created.push(
        viewer.entities.add({
          polyline: { positions: points, width: 3, material: colour, clampToGround: true },
        }),
      );
    }

    draftRef.current = created;
  }

  /** Shows the running total while the user is still adding points. */
  function refreshLive() {
    const Cesium = cesiumRef.current;
    const points = pointsRef.current;
    if (!Cesium) return;

    if (tool === "distance") {
      setResult(
        points.length < 2
          ? { title: "Distance", lines: ["Click a second point to start measuring."] }
          : {
              title: "Distance",
              lines: [
                `Points ${points.length}`,
                `Total ${formatDistance(geodesicLength(Cesium, points))}`,
                "Press Finish or double-click to complete.",
              ],
            },
      );
    } else if (tool === "area") {
      setResult(
        points.length < 3
          ? { title: "Area", lines: ["Click at least three corners."] }
          : {
              title: "Area",
              lines: [
                `Corners ${points.length}`,
                `Area ${formatArea(polygonAreaM2(lonLatOf(Cesium, points)))}`,
                "Press Finish or double-click to close the area.",
              ],
            },
      );
    } else if (tool === "section") {
      setResult(
        points.length < 2
          ? { title: "Section", lines: ["Click at least two points to draw a line."] }
          : {
              title: "Section",
              lines: [
                `Points ${points.length}`,
                `Length ${formatDistance(geodesicLength(Cesium, points))}`,
                "Press Finish to draw the elevation profile.",
              ],
            },
      );
    }
  }

  function handleClick(position: any) {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!viewer || !Cesium || tool === "none") return;

    const point = pickPoint(position);
    if (!point) return;

    if (tool === "coords") {
      const d = toDegrees(Cesium, point);

      measureRef.current.push(
        viewer.entities.add({
          position: point,
          point: {
            pixelSize: 8,
            color: Cesium.Color.fromCssColorString(ACCENT),
            outlineColor: Cesium.Color.BLACK,
            outlineWidth: 1,
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
          label: {
            text: `${d.lat.toFixed(5)}, ${d.lon.toFixed(5)}`,
            font: "12px sans-serif",
            pixelOffset: new Cesium.Cartesian2(0, -14),
            fillColor: Cesium.Color.WHITE,
            showBackground: true,
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
        }),
      );

      setResult({
        title: "Coordinates",
        lines: [
          `Latitude ${d.lat.toFixed(6)}°`,
          `Longitude ${d.lon.toFixed(6)}°`,
          `Height ${d.h.toFixed(1)} m`,
          ...(ION_TOKEN ? [] : ["Heights are flat until a terrain token is added."]),
        ],
      });
      return;
    }

    pointsRef.current = [...pointsRef.current, point];
    setPointCount(pointsRef.current.length);
    drawDraft();
    refreshLive();
  }

  /** Completes the measurement in progress and keeps it on the globe until Clear. */
  async function finishMeasure() {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!viewer || !Cesium || tool === "none" || tool === "coords") return;

    const points = dedupe(Cesium, pointsRef.current);

    try {
      if (tool === "distance" && points.length >= 2) {
        setResult({
          title: "Distance",
          lines: [`Points ${points.length}`, `Total ${formatDistance(geodesicLength(Cesium, points))}`],
        });
      } else if (tool === "area" && points.length >= 3) {
        setResult({
          title: "Area",
          lines: [`Corners ${points.length}`, `Area ${formatArea(polygonAreaM2(lonLatOf(Cesium, points)))}`],
        });
      } else if (tool === "section" && points.length >= 2) {
        const built = await buildProfile(Cesium, viewer, points);
        const heights: number[] = built.heights;
        const low = Math.min(...heights);
        const high = Math.max(...heights);

        setProfile(built);
        setResult({
          title: "Section",
          lines: [
            `Length ${formatDistance(geodesicLength(Cesium, points))}`,
            `Min ${low.toFixed(1)} m · Max ${high.toFixed(1)} m`,
            `Relief ${(high - low).toFixed(1)} m${ION_TOKEN ? "" : " (flat terrain: add a token for real relief)"}`,
          ],
        });
      } else {
        setResult({
          title: tool === "area" ? "Area" : tool === "section" ? "Section" : "Distance",
          lines: ["Not enough points to finish. Click more points, or press Clear."],
        });
        clearDraft();
        return;
      }

      measureRef.current.push(...draftRef.current);
      draftRef.current = [];
      pointsRef.current = [];
      setPointCount(0);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The measurement could not be completed.");
    }
  }

  function undoPoint() {
    pointsRef.current = pointsRef.current.slice(0, -1);
    setPointCount(pointsRef.current.length);
    drawDraft();
    refreshLive();
  }

  function clearAll() {
    clearDraft();
    removeEntities(measureRef.current);
    measureRef.current = [];
    setResult(null);
    setProfile(null);
  }

  function chooseTool(next: Tool) {
    clearDraft();
    setResult(null);
    setProfile(null);
    setTool(tool === next ? "none" : next);
  }

  /**
   * Adds a checked geo file to the top globe. Used by device uploads and by the Files panel.
   * Throws a readable message if the file cannot be shown.
   */
  async function addLayer(file: File) {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!viewer || !Cesium) throw new Error("The globe is not ready yet.");

    const problem = await checkGlobeFile(file);
    if (problem) throw new Error(problem);

    const source = await loadGlobeSource(Cesium, viewer, file);
    await viewer.dataSources.add(source);

    setLayers((previous) => [
      ...previous,
      {
        id: `${Date.now()}-${Math.random()}`,
        name: file.name,
        file,
        source,
        visibleFirst: true,
        visibleTerrain: true,
      },
    ]);

    viewer.flyTo(source);
  }

  /** Upload from device: the file is checked, saved to your files, then shown on the globe. */
  async function handleDeviceFile(file: File) {
    setBusy(true);
    setError("");

    try {
      const problem = await checkGlobeFile(file);
      if (problem) throw new Error(problem);

      await saveGlobeFileToLibrary(file);
      await addLayer(file);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "This file could not be shown on the globe.");
    } finally {
      setBusy(false);
    }
  }

  function toggleFirstGlobeLayer(layer: DataLayer) {
    const visibleFirst = !layer.visibleFirst;
    layer.source.show = visibleFirst;
    setLayers((previous) => previous.map((item) => (item.id === layer.id ? { ...item, visibleFirst } : item)));
  }

  function toggleTerrainGlobeLayer(id: string) {
    setLayers((previous) =>
      previous.map((item) => (item.id === id ? { ...item, visibleTerrain: !item.visibleTerrain } : item)),
    );
  }

  function zoomTo(layer: DataLayer) {
    viewerRef.current?.flyTo(layer.source);
  }

  function removeLayer(layer: DataLayer) {
    viewerRef.current?.dataSources.remove(layer.source, true);
    setLayers((previous) => previous.filter((item) => item.id !== layer.id));
  }
  /** Returns the top globe to its original whole-globe view. Measurements and layers are kept. */
  function resetTopView() {
    viewerRef.current?.camera.flyHome(1.5);
  }
  /** Flies the globe to a searched place, and drops a pin on it. */
  function flyToPlace(place: PlaceResult) {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!viewer || !Cesium) return;

    if (searchPinRef.current) viewer.entities.remove(searchPinRef.current);

    searchPinRef.current = viewer.entities.add({
      position: Cesium.Cartesian3.fromDegrees(place.lon, place.lat, 0),
      point: {
        pixelSize: 10,
        color: Cesium.Color.fromCssColorString(ACCENT),
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 1,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
      label: {
        text: place.label.slice(0, 40),
        font: "12px sans-serif",
        pixelOffset: new Cesium.Cartesian2(0, -14),
        fillColor: Cesium.Color.WHITE,
        showBackground: true,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
    });

    if (place.bbox) {
      const [south, north, west, east] = place.bbox;
      viewer.camera.flyTo({ destination: Cesium.Rectangle.fromDegrees(west, south, east, north), duration: 2 });
    } else {
      viewer.camera.flyTo({ destination: Cesium.Cartesian3.fromDegrees(place.lon, place.lat, 3000), duration: 2 });
    }
  }

  const activeTool = TOOLS.find((item) => item.id === tool);

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <input
        ref={fileRef}
        type="file"
        accept={GLOBE_ACCEPT}
        hidden
        disabled={busy}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void handleDeviceFile(file);
          event.target.value = "";
        }}
      />

      <LocationSearch onSelect={flyToPlace} />

      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <AttachMenu
          disabled={!ready || busy}
          onDevice={() => fileRef.current?.click()}
          onFiles={() => setFilesOpen(true)}
        />

        <span style={divider} />

        {(Object.keys(BASE_LAYERS) as BaseKey[]).map((key) => (
          <button
            key={key}
            type="button"
            className={base === key ? "primary-button" : "secondary-button"}
            style={smallButton}
            onClick={() => setBase(key)}
          >
            {BASE_LAYERS[key].label}
          </button>
        ))}

        {!ready && !error && <small style={{ color: "var(--muted)" }}>Loading the globe…</small>}
        {busy && <small style={{ color: "var(--muted)" }}>Loading layer…</small>}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span style={smallLabel}>Tools</span>

        {TOOLS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={tool === item.id ? "primary-button" : "secondary-button"}
            style={smallButton}
            onClick={() => chooseTool(item.id)}
            disabled={!ready}
          >
            {item.label}
          </button>
        ))}

        <span style={divider} />

        <button
          type="button"
          className="secondary-button"
          style={smallButton}
          onClick={finishMeasure}
          disabled={!activeTool || activeTool.id === "coords" || pointCount === 0}
        >
          Finish
        </button>

        <button type="button" className="secondary-button" style={smallButton} onClick={undoPoint} disabled={pointCount === 0}>
          Undo point
        </button>
                <button type="button" className="secondary-button" style={smallButton} onClick={resetTopView} disabled={!ready}>
          Reset view
        </button>
        <button type="button" className="secondary-button" style={{ ...smallButton, ...dangerButton }} onClick={clearAll}>
          Clear
        </button>
      </div>

      {activeTool && <p style={hintText}>{activeTool.hint}</p>}

      {!ION_TOKEN && (
        <p style={hintText}>
          Terrain is flat until a Cesium token is added (NEXT_PUBLIC_CESIUM_ION_TOKEN in .env.local). Heights and
          sections show no relief until then.
        </p>
      )}

      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 280px", gap: 12, minWidth: 0 }}>
        <div
          ref={hostRef}
          style={{ height: 560, borderRadius: 12, overflow: "hidden", border: "1px solid var(--border)", minWidth: 0 }}
        />

        <aside
          style={{
            border: "1px solid var(--border)",
            borderRadius: 12,
            padding: 12,
            display: "grid",
            gap: 10,
            alignContent: "start",
            maxHeight: 560,
            overflowY: "auto",
          }}
        >
          <span style={smallLabel}>Results</span>

          {result ? (
            <div style={card}>
              <strong>{result.title}</strong>
              {result.lines.map((line) => (
                <span key={line}>{line}</span>
              ))}
            </div>
          ) : (
            <p style={{ ...hintText, margin: 0 }}>Choose a tool above to measure or read the globe.</p>
          )}

          <span style={smallLabel}>Layers</span>

          {layers.length === 0 ? (
            <p style={{ ...hintText, margin: 0 }}>Attach a file to add a layer to the map.</p>
          ) : (
            layers.map((layer) => (
              <div
                key={layer.id}
                style={{ display: "grid", gap: 8, padding: 8, border: "1px solid var(--border)", borderRadius: 8 }}
              >
                <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12, minWidth: 0 }}>
                  <input type="checkbox" checked={layer.visibleFirst} onChange={() => toggleFirstGlobeLayer(layer)} />
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{layer.name}</span>
                </label>

                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button className="secondary-button" style={smallButton} onClick={() => zoomTo(layer)}>
                    Zoom
                  </button>

                  {onSendToChat && (
                    <button className="secondary-button" style={smallButton} onClick={() => onSendToChat(layer.file)}>
                      Send to AI
                    </button>
                  )}

                  <button
                    className="secondary-button"
                    style={{ ...smallButton, ...dangerButton }}
                    onClick={() => removeLayer(layer)}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))
          )}
        </aside>
      </div>

      {profile && (
        <div style={{ ...card, gap: 8 }}>
          <span style={smallLabel}>Elevation profile</span>
          <ProfileChart profile={profile} />
        </div>
      )}

      <DemGridView
        layers={layers}
        onToggleTerrainLayer={toggleTerrainGlobeLayer}
        onZoomLayer={zoomTo}
        onRemoveLayer={removeLayer}
      />

      <FilesSideModal open={filesOpen} onClose={() => setFilesOpen(false)} onLoad={addLayer} />
    </div>
  );
}