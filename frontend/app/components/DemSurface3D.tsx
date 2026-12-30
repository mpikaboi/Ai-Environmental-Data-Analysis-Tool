"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { DemGrid } from "../../lib/demGrid";

const MAX_SIDE = 300;

const EARTH_SCALE: [number, string][] = [
  [0, "#2f7d4a"],
  [0.3, "#8fc26a"],
  [0.55, "#e4d08a"],
  [0.75, "#b5803f"],
  [1, "#f7f1e6"],
];

const smallLabel: CSSProperties = {
  color: "var(--muted)",
  fontSize: 9,
  letterSpacing: 1.3,
  textTransform: "uppercase",
};
const smallButton: CSSProperties = { fontSize: 12, padding: "5px 10px" };
const hint: CSSProperties = { margin: 0, fontSize: 12, color: "var(--muted)" };

/** A thinned copy of the grid for display. The full grid is kept for exports and drainage. */
function thinned(grid: DemGrid) {
  const stride = Math.max(1, Math.ceil(Math.max(grid.cols, grid.rows) / MAX_SIDE));

  const x: number[] = [];
  for (let c = 0; c < grid.cols; c += stride) x.push(grid.xDistances[c]);

  const y: number[] = [];
  for (let r = 0; r < grid.rows; r += stride) y.push(grid.yDistances[r]);

  const z: (number | null)[][] = [];
  for (let r = 0; r < grid.rows; r += stride) {
    const row: (number | null)[] = [];
    for (let c = 0; c < grid.cols; c += stride) row.push(grid.elevations[r][c]);
    z.push(row);
  }

  return { x, y, z };
}

type DemSurface3DProps = {
  grid: DemGrid;
  /** Shown between the model and the controls, for example the statistics cards. */
  details?: ReactNode;
};

export function DemSurface3D({ grid, details }: DemSurface3DProps) {
  const plotRef = useRef<HTMLDivElement>(null);
  const [exaggeration, setExaggeration] = useState(2);
  const [contours, setContours] = useState(true);
  const [view, setView] = useState(0);

  const minZ = grid.minElevation;
  const maxZ = grid.maxElevation;

  // A new grid, or Reset view, gives a new camera. Changing exaggeration keeps the current camera.
  useEffect(() => {
    setView((value) => value + 1);
  }, [grid]);

  useEffect(() => {
    const node = plotRef.current;
    if (!node || minZ === null || maxZ === null) return;

    let cancelled = false;

    (async () => {
      const Plotly = (await import("plotly.js-dist-min")).default as any;
      if (cancelled) return;

      const data = thinned(grid);
      const width = Math.max(...data.x) - Math.min(...data.x) || 1;
      const depth = Math.max(...data.y) - Math.min(...data.y) || 1;
      const relief = maxZ - minZ || 1;
      const base = Math.max(width, depth);

      // Horizontal proportions stay true. Height is scaled by the exaggeration and clamped.
      const aspect = {
        x: width / base,
        y: depth / base,
        z: Math.min(Math.max((relief * exaggeration) / base, 0.02), 1.2),
      };

      const axis = (title: string) => ({
        title: { text: title },
        showbackground: false,
        gridcolor: "rgba(160,180,190,0.25)",
        zerolinecolor: "rgba(160,180,190,0.25)",
        color: "#cfd8dc",
      });

      const trace = {
        type: "surface",
        x: data.x,
        y: data.y,
        z: data.z,
        cmin: minZ,
        cmax: maxZ,
        colorscale: EARTH_SCALE,
        connectgaps: false,
        colorbar: { title: { text: "Elevation (m)" }, thickness: 14, len: 0.7 },
        lighting: { ambient: 0.55, diffuse: 0.9, specular: 0.15, roughness: 0.6, fresnel: 0.1 },
        lightposition: { x: -2000, y: 4000, z: 6000 },
        contours: {
          z: { show: contours, usecolormap: false, color: "rgba(40,30,20,0.6)", width: 1, highlight: false },
        },
        hovertemplate: "East %{x:.1f} m<br>North %{y:.1f} m<br>Elevation %{z:.1f} m<extra></extra>",
      };

      Plotly.react(
        node,
        [trace],
        {
          uirevision: `dem-${view}`,
          height: 560,
          margin: { l: 0, r: 0, t: 10, b: 0 },
          paper_bgcolor: "rgba(0,0,0,0)",
          font: { color: "#cfd8dc" },
          scene: {
            bgcolor: "rgba(0,0,0,0)",
            aspectmode: "manual",
            aspectratio: aspect,
            camera: { eye: { x: 1.5, y: -1.5, z: 0.9 } },
            xaxis: axis("East (m)"),
            yaxis: axis("North (m)"),
            zaxis: { ...axis("Elevation (m)"), range: [minZ, maxZ + relief * 0.05] },
          },
        },
        { responsive: false, displaylogo: false },
      );
    })().catch(() => {
      /* the surface could not be drawn; the details above still show the grid */
    });

    return () => {
      cancelled = true;
    };
  }, [grid, exaggeration, contours, view, minZ, maxZ]);

  // Free the chart when the component is removed.
  useEffect(() => {
    return () => {
      const node = plotRef.current;
      if (!node) return;
      import("plotly.js-dist-min").then((module) => (module.default as any).purge(node));
    };
  }, []);

  if (minZ === null || maxZ === null) {
    return <p style={hint}>No valid heights to draw. Check the elevation source.</p>;
  }

  return (
    <section style={{ display: "grid", gap: 12 }}>
      <span style={smallLabel}>3D terrain viewer</span>

      {/* The 3D model comes first. */}
      <div
        ref={plotRef}
        style={{
          height: 560,
          width: "100%",
          overflow: "hidden",
          border: "1px solid var(--border)",
          borderRadius: 12,
        }}
      />

      {/* The details, such as the statistics cards, sit below the model. */}
      {details}

      {/* The controls sit below everything. */}
      <p style={hint}>Drag to rotate, scroll to zoom. Hover to read a height.</p>

      <div style={{ display: "flex", gap: 14, alignItems: "end", flexWrap: "wrap" }}>
        <label style={{ fontSize: 12, display: "grid", gap: 4, width: 240 }}>
          Vertical exaggeration: {exaggeration.toFixed(1)}×
          <input
            type="range"
            min={1}
            max={10}
            step={0.5}
            value={exaggeration}
            onChange={(event) => setExaggeration(Number(event.target.value))}
          />
        </label>

        <label style={{ fontSize: 12, display: "flex", gap: 6, alignItems: "center" }}>
          <input type="checkbox" checked={contours} onChange={(event) => setContours(event.target.checked)} />
          Contour lines
        </label>

        <button type="button" className="secondary-button" style={smallButton} onClick={() => setView((value) => value + 1)}>
          Reset view
        </button>

        <span style={hint}>
          Relief {(maxZ - minZ).toFixed(1)} m · {minZ.toFixed(1)} m to {maxZ.toFixed(1)} m
        </span>
      </div>
    </section>
  );
}