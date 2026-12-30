"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */

import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { DemGrid } from "../../lib/demGrid";
import { runTopographic, toMetres, type TopoResult } from "../../lib/topoMap";
import { dangerButton } from "./viewKit";

const PLOT_HEIGHT = 560;

const smallLabel: CSSProperties = {
  color: "var(--muted)",
  fontSize: 9,
  letterSpacing: 1.3,
  textTransform: "uppercase",
};
const smallButton: CSSProperties = { fontSize: 12, padding: "5px 10px" };
const hint: CSSProperties = { margin: 0, fontSize: 12, color: "var(--muted)" };

export function TopoMapView({ grid }: { grid: DemGrid }) {
  const plotRef = useRef<HTMLDivElement>(null);
  const [result, setResult] = useState<TopoResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // A new grid invalidates the previous map.
  useEffect(() => {
    setResult(null);
    setError("");
  }, [grid]);

  async function build() {
    setBusy(true);
    setError("");

    try {
      setResult(await runTopographic(grid.elevations, grid.measuredSpacingM));
    } catch (failure) {
      setResult(null);
      setError(failure instanceof Error ? failure.message : "The topographic map could not be built.");
    } finally {
      setBusy(false);
    }
  }

  /** Removes the generated topographic map. The grid, 3D model and boundary are kept. */
  function clearMap() {
    setResult(null);
    setError("");
  }

  // Draw the map into the frame. The frame is only rendered while a map exists.
  useEffect(() => {
    const node = plotRef.current;
    if (!result || !node) return;

    let cancelled = false;

    (async () => {
      const Plotly = (await import("plotly.js-dist-min")).default as any;
      if (cancelled) return;

      const minorX: (number | null)[] = [];
      const minorY: (number | null)[] = [];
      const majorX: (number | null)[] = [];
      const majorY: (number | null)[] = [];
      const labelX: number[] = [];
      const labelY: number[] = [];
      const labelText: string[] = [];
      const decimals = result.contour_interval_m < 1 ? 1 : 0;

      for (const line of result.contours) {
        const pts = toMetres(line.points, grid.xDistances, grid.yDistances);
        const xs = line.major ? majorX : minorX;
        const ys = line.major ? majorY : minorY;

        for (const [x, y] of pts) {
          xs.push(x);
          ys.push(y);
        }
        xs.push(null);
        ys.push(null);

        if (line.major && pts.length > 1) {
          const mid = pts[Math.floor(pts.length / 2)];
          labelX.push(mid[0]);
          labelY.push(mid[1]);
          labelText.push(line.level.toFixed(decimals));
        }
      }

      Plotly.react(
        node,
        [
          {
            type: "heatmap",
            x: grid.xDistances,
            y: grid.yDistances,
            z: result.hillshade,
            colorscale: [
              [0, "#1a1a1a"],
              [1, "#ffffff"],
            ],
            zmin: 0,
            zmax: 1,
            showscale: false,
            hoverinfo: "skip",
          },
          {
            type: "scatter",
            mode: "lines",
            x: minorX,
            y: minorY,
            line: { color: "#c08a5b", width: 0.9 },
            hoverinfo: "skip",
            showlegend: false,
          },
          {
            type: "scatter",
            mode: "lines",
            x: majorX,
            y: majorY,
            line: { color: "#8b4513", width: 1.8 },
            hoverinfo: "skip",
            showlegend: false,
          },
          {
            type: "scatter",
            mode: "text",
            x: labelX,
            y: labelY,
            text: labelText,
            textfont: { size: 11, color: "#3b2412" },
            hoverinfo: "skip",
            showlegend: false,
          },
        ],
        {
          autosize: true,
          height: PLOT_HEIGHT,
          margin: { l: 60, r: 10, t: 10, b: 50 },
          paper_bgcolor: "rgba(0,0,0,0)",
          plot_bgcolor: "rgba(0,0,0,0)",
          font: { color: "#cfd8dc" },
          xaxis: { title: { text: "East (m)" }, fixedrange: true },
          yaxis: { title: { text: "North (m)" }, scaleanchor: "x", scaleratio: 1, fixedrange: true },
        },
        { responsive: false, displaylogo: false },
      );
    })().catch(() => {
      if (!cancelled) setError("The topographic map could not be drawn.");
    });

    // When the map is cleared or rebuilt, free the chart before its frame is removed.
    return () => {
      cancelled = true;
      import("plotly.js-dist-min").then((module) => (module.default as any).purge(node));
    };
  }, [result, grid]);

  return (
    <section style={{ display: "grid", gap: 12 }}>
      <span style={smallLabel}>Topographic map</span>
      <p style={hint}>
        Hillshade (grey relief) with contour lines from the elevation grid above. Bold lines mark every{" "}
        {result?.major_every ?? 5}th contour and are labelled.
      </p>

      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <button type="button" className="primary-button" style={smallButton} onClick={build} disabled={busy}>
          {busy ? "Building…" : "Build topographic map"}
        </button>

        <button
          type="button"
          className="secondary-button"
          style={{ ...smallButton, ...dangerButton }}
          onClick={clearMap}
          disabled={!result && !error}
        >
          Clear map
        </button>

        {result && (
          <span style={hint}>
            Contour interval {result.contour_interval_m} m · relief {result.relief_m} m · {result.min_m} m to{" "}
            {result.max_m} m
          </span>
        )}
      </div>

      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}

      {/* The frame exists only while a map is shown. When there is no map, nothing is drawn. */}
      {result && (
        <div
          style={{
            position: "relative",
            width: "100%",
            height: PLOT_HEIGHT,
            overflow: "hidden",
            border: "1px solid var(--border)",
            borderRadius: 12,
          }}
        >
          <div ref={plotRef} style={{ position: "absolute", inset: 0 }} />
        </div>
      )}
    </section>
  );
}