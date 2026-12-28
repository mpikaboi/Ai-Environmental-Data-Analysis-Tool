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
import { TopoMapView } from "./TopoMapView";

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

export function DemGridView() {
  const hostRef = useRef<HTMLDivElement>(null);
  const plotRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<any>(null);
  const cesiumRef = useRef<any>(null);
  const pointsRef = useRef<LonLat[]>([]);
  const aliveRef = useRef(true);

  const [ready, setReady] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [points, setPoints] = useState<LonLat[]>([]);
  const [closed, setClosed] = useState(false);
  const [spacing, setSpacing] = useState<number>(5);

  const [sourceId, setSourceId] = useState<SourceId>("world");
  const [assetId, setAssetId] = useState("");
  const [gridFile, setGridFile] = useState<AscGrid | null>(null);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState("");
  const [grid, setGrid] = useState<DemGrid | null>(null);

  const nodeEstimate = closed ? countGridNodes(points, spacing) : 0;
  const tooMany = nodeEstimate > MAX_GRID_NODES;
  const sourceDetail = SOURCE_OPTIONS.find((s) => s.id === sourceId)?.detail ?? "";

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
    };
  }, []);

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
  // Draw the 3D elevation surface below the map.
  useEffect(() => {
    const node = plotRef.current;
    if (!grid || !node) return;

    let cancelled = false;

    (async () => {
      const Plotly = (await import("plotly.js-dist-min")).default as any;
      if (cancelled) return;

      const width = Math.max(...grid.xDistances, 1);
      const depth = Math.max(...grid.yDistances, 1);
      const minZ = grid.minElevation ?? 0;
      const maxZ = grid.maxElevation ?? 1;
      const relief = Math.max(maxZ - minZ, 1);

      // Keep real horizontal proportions. Height is drawn at its true scale relative to width,
      // clamped so a bad or very tall value cannot stretch the view across the screen.
      const ratioX = 1;
      const ratioY = Math.min(Math.max(depth / width, 0.1), 10);
      const ratioZ = Math.min(Math.max(relief / width, 0.05), 1);

      Plotly.react(
        node,
        [
          {
            type: "surface",
            x: grid.xDistances,
            y: grid.yDistances,
            z: grid.elevations,
            colorscale: "Earth",
            connectgaps: false,
            colorbar: { title: { text: "Elevation (m)" } },
            hovertemplate: "East %{x:.1f} m<br>North %{y:.1f} m<br>Elevation %{z:.2f} m<extra></extra>",
          },
        ],
        {
          height: 520,
          margin: { l: 0, r: 0, t: 20, b: 0 },
          paper_bgcolor: "rgba(0,0,0,0)",
          font: { color: "#cfd8dc" },
                  scene: {
            bgcolor: "rgba(0,0,0,0)",
            xaxis: {
              title: { text: "Distance west to east (m)" },
              showbackground: false,
              gridcolor: "rgba(160,180,190,0.25)",
              color: "#cfd8dc",
              zerolinecolor: "rgba(160,180,190,0.25)",
            },
            yaxis: {
              title: { text: "Distance south to north (m)" },
              showbackground: false,
              gridcolor: "rgba(160,180,190,0.25)",
              color: "#cfd8dc",
              zerolinecolor: "rgba(160,180,190,0.25)",
            },
            zaxis: {
              title: { text: "Elevation (m)" },
              range: [minZ - relief * 0.05, maxZ + relief * 0.05],
              showbackground: false,
              gridcolor: "rgba(160,180,190,0.25)",
              color: "#cfd8dc",
              zerolinecolor: "rgba(160,180,190,0.25)",
            },
            aspectmode: "manual",
            aspectratio: { x: ratioX, y: ratioY, z: ratioZ },
          },
        },
        { responsive: true, displaylogo: false },
      );
    })().catch(() => {
      if (!cancelled) setError("The 3D model could not be drawn.");
    });

    return () => {
      cancelled = true;
    };
  }, [grid]);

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

  return (
    <section style={{ display: "grid", gap: 12 }}>
      <div>
        <span style={smallLabel}>Terrain grid and 3D model</span>
        <p style={hint}>
          Draw a boundary, choose an elevation source and grid spacing, then generate. Distances are measured by Cesium.
        </p>
      </div>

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
        <button type="button" className="secondary-button" style={{ ...smallButton, ...dangerButton }} onClick={clearAll}>
          Clear
        </button>
        <span style={{ fontSize: 12, color: "var(--muted)" }}>
          {drawing ? `${points.length} corner${points.length === 1 ? "" : "s"}` : closed ? "Boundary set" : ""}
        </span>
      </div>

      <div
        ref={hostRef}
        style={{ height: 460, borderRadius: 12, overflow: "hidden", border: "1px solid var(--border)", minWidth: 0 }}
      />

      <div style={{ ...card, gap: 10 }}>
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
              Heights are read from this file. Cesium does not sample it, so the 3D map still shows Cesium terrain.
            </small>
          </div>
        )}
      </div>

      <div style={{ display: "flex", gap: 10, alignItems: "end", flexWrap: "wrap" }}>
        <label style={{ fontSize: 12, display: "grid", gap: 4 }}>
          Grid spacing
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
        </label>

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
      </div>

      {busy && progress && (
        <small style={{ color: "var(--muted)" }}>
          Sampling elevations: {progress.done.toLocaleString()} of {progress.total.toLocaleString()} points
        </small>
      )}

      {!ION_TOKEN && sourceId !== "grid" && (
        <p style={hint}>No Cesium token is set (NEXT_PUBLIC_CESIUM_ION_TOKEN). Use the uploaded grid or flat source.</p>
      )}

      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}

      {grid && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10 }}>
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

          <div ref={plotRef} style={{ width: "100%", border: "1px solid var(--border)", borderRadius: 12 }} />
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