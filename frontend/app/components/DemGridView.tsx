"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ION_TOKEN, loadCesium } from "../../lib/cesiumLoader";
import { parseAsc, type AscGrid } from "../../lib/ascGrid";
import {
  MAX_GRID_NODES,
  SPACING_OPTIONS,
  countGridNodes,
  generateDemGrid,
  ringAreaM2,
  type DemGrid,
  type LonLat,
} from "../../lib/demGrid";
import { SOURCE_OPTIONS, prepareSource, type SourceChoice, type SourceId } from "../../lib/elevationSources";
import { dangerButton } from "./viewKit";
import { DrainagePanel } from "./DrainagePanel";
import { DemSurface3D } from "./DemSurface3D";
import { TopoMapView } from "./TopoMapView";
import { KmlLayerList } from "./KmlLayerList";
import { loadGlobeSource } from "../../lib/geoFiles";

export type SharedKmlLayer = {
  id: string;
  name: string;
  file: File;
  source: any;
  visibleFirst: boolean;
  visibleTerrain: boolean;
};

const ACCENT = "#00f0c0";
const ESRI_SATELLITE =
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const MAX_FILE_BYTES = 60 * 1024 * 1024;

const smallLabel: CSSProperties = {
  color: "var(--muted)",
  fontSize: 9,
  letterSpacing: 1.3,
  textTransform: "uppercase",
};
const smallButton: CSSProperties = { fontSize: 12, padding: "5px 10px" };
const hint: CSSProperties = { margin: 0, fontSize: 12, color: "var(--muted)" };
const card: CSSProperties = {
  border: "1px solid var(--border)",
  borderRadius: 12,
  padding: 12,
  display: "grid",
  gap: 4,
  fontSize: 12,
};
const field: CSSProperties = {
  padding: "6px 8px",
  borderRadius: 8,
  border: "1px solid var(--border)",
  background: "var(--surface-raised)",
  color: "inherit",
  fontSize: 12,
};

function fmtArea(m2: number) {
  if (m2 >= 1e6) return `${(m2 / 1e6).toFixed(3)} km²`;
  if (m2 >= 1e4) return `${(m2 / 1e4).toFixed(2)} ha`;
  return `${m2.toFixed(1)} m²`;
}

function fmtMetres(m: number) {
  return m >= 1000 ? `${(m / 1000).toFixed(3)} km` : `${m.toFixed(1)} m`;
}

function fmtElev(value: number | null) {
  return value === null ? "–" : `${value.toFixed(1)} m`;
}

type DemGridViewProps = {
  layers: SharedKmlLayer[];
  onToggleTerrainLayer: (id: string) => void;
  onZoomLayer: (layer: SharedKmlLayer) => void;
  onRemoveLayer: (layer: SharedKmlLayer) => void;
};

export function DemGridView({ layers, onToggleTerrainLayer, onZoomLayer, onRemoveLayer }: DemGridViewProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<any>(null);
  const cesiumRef = useRef<any>(null);
  const pointsRef = useRef<LonLat[]>([]);
  const aliveRef = useRef(true);
  const layersRef = useRef<SharedKmlLayer[]>([]);
  const kmlSourcesRef = useRef<Map<string, any>>(new Map());
  const kmlLoadingRef = useRef<Set<string>>(new Set());

  const [ready, setReady] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [points, setPoints] = useState<LonLat[]>([]);
  const [closed, setClosed] = useState(false);
  const [spacing, setSpacing] = useState<number>(5);

  const [sourceId, setSourceId] = useState<SourceId>("copernicus");
  const [assetId, setAssetId] = useState("");
  const [gridFile, setGridFile] = useState<AscGrid | null>(null);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState("");
  const [grid, setGrid] = useState<DemGrid | null>(null);

  const nodeEstimate = closed ? countGridNodes(points, spacing) : 0;
  const tooMany = nodeEstimate > MAX_GRID_NODES;
  const sourceDetail = SOURCE_OPTIONS.find((s) => s.id === sourceId)?.detail ?? "";

  // Keep a current copy of the layers for async loads.
  useEffect(() => {
    layersRef.current = layers;
  }, [layers]);

  // Create the map once, on the client. The terrain is set when you generate.
  useEffect(() => {
    aliveRef.current = true;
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
        homeButton: false,
        sceneModePicker: false,
        navigationHelpButton: false,
        infoBox: false,
        selectionIndicator: false,
      });

      viewer.imageryLayers.addImageryProvider(
        new Cesium.UrlTemplateImageryProvider({ url: ESRI_SATELLITE, maximumLevel: 19, credit: "Tiles © Esri" }),
      );
      viewer.scene.globe.depthTestAgainstTerrain = true;

      if (cancelled) {
        viewer.destroy();
        return;
      }

      cesiumRef.current = Cesium;
      viewerRef.current = viewer;
      setReady(true);
    })().catch((failure) => {
      if (!cancelled) setError(failure instanceof Error ? failure.message : "The map could not be loaded.");
    });

    return () => {
      cancelled = true;
      aliveRef.current = false;
      viewerRef.current?.destroy();
      viewerRef.current = null;
      cesiumRef.current = null;
      kmlSourcesRef.current.clear();
      kmlLoadingRef.current.clear();
    };
  }, []);

  // Show the shared KML layers ticked for the lower globe. Each file loads once, the first time it is ticked.
  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!ready || !viewer || !Cesium) return;

    const present = new Set(layers.map((layer) => layer.id));

    for (const [id, source] of Array.from(kmlSourcesRef.current.entries())) {
      if (!present.has(id)) {
        viewer.dataSources.remove(source, true);
        kmlSourcesRef.current.delete(id);
      }
    }

    for (const layer of layers) {
      const existing = kmlSourcesRef.current.get(layer.id);

      if (existing) {
        existing.show = layer.visibleTerrain;
        continue;
      }

      if (!layer.visibleTerrain || kmlLoadingRef.current.has(layer.id)) continue;

      kmlLoadingRef.current.add(layer.id);

            loadGlobeSource(Cesium, viewer, layer.file)
        .then(async (source: any) => {
          kmlLoadingRef.current.delete(layer.id);

          const current = layersRef.current.find((item) => item.id === layer.id);
          if (!aliveRef.current || !current) return;

          await viewer.dataSources.add(source);
          source.show = current.visibleTerrain;
          kmlSourcesRef.current.set(layer.id, source);
        })
        .catch(() => {
          kmlLoadingRef.current.delete(layer.id);
          if (aliveRef.current) setError(`${layer.name} could not be shown on the lower globe.`);
        });
    }
  }, [layers, ready]);

  // While drawing, each click adds a corner of the boundary.
  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!ready || !viewer || !Cesium || !drawing) return;

    const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
    handler.setInputAction((event: any) => {
      let cartesian: any;
      try {
        cartesian = viewer.scene.pickPosition(event.position);
      } catch {
        cartesian = undefined;
      }
      if (!cartesian) cartesian = viewer.camera.pickEllipsoid(event.position, viewer.scene.globe.ellipsoid);
      if (!cartesian) return;

      const c = Cesium.Cartographic.fromCartesian(cartesian);
      const corner: LonLat = [Cesium.Math.toDegrees(c.longitude), Cesium.Math.toDegrees(c.latitude)];

      pointsRef.current = [...pointsRef.current, corner];
      setPoints(pointsRef.current);
      setGrid(null);
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

    return () => handler.destroy();
  }, [ready, drawing]);

  // Draw the corners and boundary on the map.
  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!ready || !viewer || !Cesium) return;

    viewer.entities.removeAll();
    const colour = Cesium.Color.fromCssColorString(ACCENT);

    for (const [lon, lat] of points) {
      viewer.entities.add({
        position: Cesium.Cartesian3.fromDegrees(lon, lat, 0),
        point: {
          pixelSize: 8,
          color: colour,
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 1,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
      });
    }

    const flat = points.flat();

    if (closed && points.length >= 3) {
      viewer.entities.add({
        polygon: {
          hierarchy: new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(flat)),
          material: colour.withAlpha(0.25),
          outline: true,
          outlineColor: colour,
        },
      });
    } else if (points.length >= 2) {
      viewer.entities.add({
        polyline: {
          positions: Cesium.Cartesian3.fromDegreesArray(flat),
          width: 3,
          material: colour,
          clampToGround: true,
        },
      });
    }
  }, [points, closed, ready]);

    // Zooms the lower globe to a layer. If the layer is not on the lower globe yet, it is loaded there first.
  async function zoomLower(layer: SharedKmlLayer) {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!viewer || !Cesium) return;

    let source = kmlSourcesRef.current.get(layer.id);

    if (!source) {
      // Another load of this layer is already running, so do not start a second one.
      if (kmlLoadingRef.current.has(layer.id)) return;

      kmlLoadingRef.current.add(layer.id);

      try {
        source = await loadGlobeSource(Cesium, viewer, layer.file);
        await viewer.dataSources.add(source);
        source.show = layer.visibleTerrain;
        kmlSourcesRef.current.set(layer.id, source);
      } catch {
        setError(`${layer.name} could not be shown on the lower globe.`);
        return;
      } finally {
        kmlLoadingRef.current.delete(layer.id);
      }
    }

        // Look straight down at the layer (pitch -90°), so boundaries can be drawn accurately.
    viewer.flyTo(source, {
      offset: new Cesium.HeadingPitchRange(0, Cesium.Math.toRadians(-90), 0),
      duration: 1.5,
    });
  }
    /** Returns the lower globe to its original whole-globe view. Boundaries and layers are kept. */
  function resetLowerView() {
    viewerRef.current?.camera.flyHome(1.5);
  }
  function startBoundary() {
    pointsRef.current = [];
    setPoints([]);
    setClosed(false);
    setGrid(null);
    setError("");
    setDrawing(true);
  }

  function finishBoundary() {
    if (pointsRef.current.length < 3) {
      setError("Click at least three corners before finishing.");
      return;
    }
    setDrawing(false);
    setClosed(true);
  }

  function undoPoint() {
    if (!drawing) return;
    pointsRef.current = pointsRef.current.slice(0, -1);
    setPoints(pointsRef.current);
    setGrid(null);
  }

  function clearAll() {
    pointsRef.current = [];
    setPoints([]);
    setClosed(false);
    setDrawing(false);
    setGrid(null);
    setError("");
  }

  async function loadGridFile(file: File) {
    setError("");
    setGrid(null);

    if (file.size > MAX_FILE_BYTES) {
      setGridFile(null);
      setError("This grid is larger than 60 MB. Clip it to your site first.");
      return;
    }

    try {
      setGridFile(parseAsc(await file.text(), file.name));
    } catch (failure) {
      setGridFile(null);
      setError(failure instanceof Error ? failure.message : "The grid file could not be read.");
    }
  }

  function buildChoice(): SourceChoice | string {
    if (sourceId === "copernicus") return { id: "copernicus", ring: points, spacing };
    if (sourceId === "world") return { id: "world" };
    if (sourceId === "flat") return { id: "flat" };
    if (sourceId === "ion") return { id: "ion", assetId: Number(assetId) };
    if (!gridFile) return "Upload an .asc grid file first.";
    return { id: "grid", grid: gridFile };
  }

  async function generate() {
    const Cesium = cesiumRef.current;
    const viewer = viewerRef.current;
    if (!Cesium || !viewer || !closed) return;

    const choice = buildChoice();
    if (typeof choice === "string") {
      setError(choice);
      return;
    }

    setBusy(true);
    setError("");
    setGrid(null);
    setProgress({ done: 0, total: 0 });

    try {
      const sampler = await prepareSource(Cesium, viewer, choice);
      const result = await generateDemGrid(
        Cesium,
        points,
        spacing,
        sampler,
        (done, total) => setProgress({ done, total }),
        () => !aliveRef.current,
      );
      if (aliveRef.current) setGrid(result);
    } catch (failure) {
      if (aliveRef.current) {
        setError(failure instanceof Error ? failure.message : "The grid could not be generated.");
      }
    } finally {
      if (aliveRef.current) {
        setBusy(false);
        setProgress(null);
      }
    }
  }

  function downloadCsv() {
    if (!grid) return;

    const header = "lon,lat,east_m,north_m,elevation_m";
    const rows = grid.points.map((p) =>
      [p.lon.toFixed(7), p.lat.toFixed(7), p.easting.toFixed(2), p.northing.toFixed(2), p.elevation.toFixed(2)].join(","),
    );

    const blob = new Blob([[header, ...rows].join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `dem-grid-${grid.spacing}m.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  // Elevation source block. Sits on the same line as grid spacing, below both visualizations.
  const elevationBlock = (
    <div style={{ ...card, gap: 10, alignContent: "start" }}>
      <span style={smallLabel}>Elevation source</span>

      <select
        value={sourceId}
        disabled={busy}
        onChange={(event) => {
          setSourceId(event.target.value as SourceId);
          setGrid(null);
          setError("");
        }}
        style={field}
      >
        {SOURCE_OPTIONS.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>

      <p style={hint}>{sourceDetail}</p>

      {sourceId === "ion" && (
        <label style={{ display: "grid", gap: 4 }}>
          Cesium ion asset ID
          <input
            value={assetId}
            onChange={(event) => setAssetId(event.target.value.replace(/\D/g, ""))}
            placeholder="e.g. 1234567"
            inputMode="numeric"
            style={field}
          />
        </label>
      )}

      {sourceId === "grid" && (
        <div style={{ display: "grid", gap: 6 }}>
          <input
            type="file"
            accept=".asc,.txt"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void loadGridFile(file);
              event.target.value = "";
            }}
            style={{ fontSize: 12 }}
          />
          {gridFile && (
            <small style={{ color: "var(--muted)" }}>
              {gridFile.name}: {gridFile.ncols} × {gridFile.nrows} cells, about {gridFile.cell.toFixed(6)}° each
            </small>
          )}
          <small style={{ color: "var(--muted)" }}>
            Heights are read from this file as they are. Cesium does not sample it, so the 3D map still shows Cesium terrain.
          </small>
        </div>
      )}
    </div>
  );

  // Grid spacing and Generate. Sits on the same line as the elevation source.
  const gridSpacingBlock = (
    <div style={{ ...card, gap: 10, alignContent: "start" }}>
      <span style={smallLabel}>Grid spacing</span>

      <select
        value={spacing}
        onChange={(event) => {
          setSpacing(Number(event.target.value));
          setGrid(null);
        }}
        disabled={busy}
        style={field}
      >
        {SPACING_OPTIONS.map((m) => (
          <option key={m} value={m}>
            {m} m
          </option>
        ))}
      </select>

      <button
        type="button"
        className="primary-button"
        style={smallButton}
        onClick={generate}
        disabled={!closed || busy || tooMany}
      >
        {busy ? "Sampling elevations…" : "Generate grid and 3D model"}
      </button>

      {closed && (
        <small style={{ color: tooMany ? "#ff8a8a" : "var(--muted)" }}>
          About {nodeEstimate.toLocaleString()} grid points in the boundary box (limit {MAX_GRID_NODES.toLocaleString()}).
          {` Area ${fmtArea(ringAreaM2(points))}.`}
        </small>
      )}

      {busy && progress && (
        <small style={{ color: "var(--muted)" }}>
          Sampling elevations: {progress.done.toLocaleString()} of {progress.total.toLocaleString()} points
        </small>
      )}

      {!ION_TOKEN && (sourceId === "world" || sourceId === "ion") && (
        <p style={hint}>No Cesium token is set (NEXT_PUBLIC_CESIUM_ION_TOKEN). Choose Copernicus GLO-30 or an uploaded grid.</p>
      )}
    </div>
  );
    // The statistics cards for a generated grid. They sit between the 3D model and its controls.
  const statsCards = grid ? (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 10 }}>
      <div style={card}>
        <span style={smallLabel}>Area</span>
        <strong>{fmtArea(grid.areaM2)}</strong>
      </div>
      <div style={card}>
        <span style={smallLabel}>Perimeter</span>
        <strong>{fmtMetres(grid.perimeterM)}</strong>
      </div>
      <div style={card}>
        <span style={smallLabel}>Grid</span>
        <strong>
          {grid.cols} × {grid.rows} · {grid.points.length.toLocaleString()} points with data
        </strong>
      </div>
      <div style={card}>
        <span style={smallLabel}>Measured spacing</span>
        <strong>{grid.measuredSpacingM.toFixed(2)} m (requested {grid.spacing} m)</strong>
      </div>
      <div style={card}>
        <span style={smallLabel}>Elevation min / mean / max</span>
        <strong>
          {fmtElev(grid.minElevation)} / {fmtElev(grid.meanElevation)} / {fmtElev(grid.maxElevation)}
        </strong>
      </div>
    </div>
  ) : null;

  return (
    <section style={{ display: "grid", gap: 12 }}>
      <div>
        <span style={smallLabel}>Terrain grid and 3D model</span>
        <p style={hint}>
          Draw a boundary, choose an elevation source and grid spacing, then generate. Distances are measured by Cesium.
        </p>
      </div>

      {/* Boundary tools, with the shared KML layers on the same line. */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button
          type="button"
          className={drawing ? "primary-button" : "secondary-button"}
          style={smallButton}
          onClick={startBoundary}
          disabled={!ready || busy}
        >
          {closed ? "Redraw boundary" : "Draw boundary"}
        </button>
        <button type="button" className="secondary-button" style={smallButton} onClick={undoPoint} disabled={!drawing || points.length === 0}>
          Undo corner
        </button>
        <button type="button" className="secondary-button" style={smallButton} onClick={finishBoundary} disabled={!drawing}>
          Finish boundary
        </button>
                <button type="button" className="secondary-button" style={smallButton} onClick={resetLowerView} disabled={!ready}>
          Reset view
        </button>
        <button type="button" className="secondary-button" style={{ ...smallButton, ...dangerButton }} onClick={clearAll}>
          Clear
        </button>
        <span style={{ fontSize: 12, color: "var(--muted)" }}>
          {drawing ? `${points.length} corner${points.length === 1 ? "" : "s"}` : closed ? "Boundary set" : ""}
        </span>

        <div style={{ marginLeft: "auto", minWidth: 0 }}>
          <KmlLayerList
            layers={layers}
            onToggle={onToggleTerrainLayer}
            onZoom={zoomLower}
            onRemove={onRemoveLayer}
          />
        </div>
      </div>

      {/* Visualizations. The globe is full width until a grid exists, then it halves and the 3D model sits beside it. */}
            <div
        style={{
          display: "grid",
          gridTemplateColumns: grid ? "minmax(0, 1fr) minmax(0, 1fr)" : "minmax(0, 1fr)",
          gap: 12,
          alignItems: "stretch",
          minWidth: 0,
        }}
      >
        {/* The globe fills the height of its row, so it reaches the elevation source row when a grid exists.
            The map keeps the same place in the tree, so the Cesium viewer is never remounted. */}
        <div style={{ position: "relative", minHeight: 460, minWidth: 0 }}>
          <div
            ref={hostRef}
            style={{
              position: "absolute",
              inset: 0,
              borderRadius: 12,
              overflow: "hidden",
              border: "1px solid var(--border)",
            }}
          />
        </div>

        {grid && <DemSurface3D grid={grid} details={statsCards} />}
      </div>

      {/* Elevation source and grid spacing, on one line below both visualizations. */}
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 12, alignItems: "start" }}>
        {elevationBlock}
        {gridSpacingBlock}
      </div>

      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}

      {grid && (
        <>
          <TopoMapView grid={grid} />
          <DrainagePanel grid={grid} />

          <div>
            <button type="button" className="secondary-button" style={smallButton} onClick={downloadCsv}>
              Export points as CSV
            </button>
          </div>
        </>
      )}
    </section>
  );
}