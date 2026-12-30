"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */

import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { DemGrid } from "../../lib/demGrid";
import { runDrainage, type DrainageResult } from "../../lib/hydrology";

const PLOT_HEIGHT = 460;

// The same ramp as the 3D viewer, so the elevations read the same in both views.
const EARTH_SCALE: [number, string][] = [
  [0, "#2f7d4a"],
  [0.3, "#8fc26a"],
  [0.55, "#e4d08a"],
  [0.75, "#b5803f"],
  [1, "#f7f1e6"],
];
const CATCHMENT = "rgba(0,240,192,0.38)";
const STREAM = "#1e90ff";
const OUTLET = "#ffb84d";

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

function nearestIndex(values: number[], target: number) {
  let best = 0;
  for (let i = 1; i < values.length; i++) {
    if (Math.abs(values[i] - target) < Math.abs(values[best] - target)) best = i;
  }
  return best;
}

/** Colour key above the plan view. Each item matches the colour used on the plot. */
function Legend() {
  const item = (colour: string, label: string) => (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12 }}>
      <span style={{ width: 14, height: 14, borderRadius: 3, background: colour, border: "1px solid var(--border)" }} />
      {label}
    </span>
  );

  return (
    <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center" }}>
      {item(CATCHMENT, "Catchment (drains to the outlet)")}
      {item(STREAM, "Stream channels")}
      {item(OUTLET, "Outlet")}
      <span style={{ fontSize: 12, color: "var(--muted)" }}>Background: elevation (m)</span>
    </div>
  );
}

export function DrainagePanel({ grid }: { grid: DemGrid }) {
  const plotRef = useRef<HTMLDivElement>(null);

  const [minArea, setMinArea] = useState("5000");
  const [outlet, setOutlet] = useState<{ row: number; col: number } | null>(null);
  const [result, setResult] = useState<DrainageResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // A new DEM invalidates the previous drainage result.
  useEffect(() => {
    setResult(null);
    setOutlet(null);
    setError("");
  }, [grid]);

  async function calculate() {
    const area = Number(minArea);
    if (!Number.isFinite(area) || area <= 0) {
      setError("Enter a minimum drainage area greater than zero.");
      return;
    }

    setBusy(true);
    setError("");

    try {
      const next = await runDrainage({
        z: grid.elevations,
        cell_m: grid.measuredSpacingM,
        min_area_m2: area,
        outlet_row: outlet?.row ?? null,
        outlet_col: outlet?.col ?? null,
      });
      setResult(next);
    } catch (failure) {
      setResult(null);
      setError(failure instanceof Error ? failure.message : "Drainage could not be calculated.");
    } finally {
      setBusy(false);
    }
  }

  // Draw the plan view. Only the display changes here. The catchment, streams and outlet are the backend's results.
  useEffect(() => {
        // Plotly adds its own methods (on, removeAllListeners) to this element at runtime.
    const node = plotRef.current as any;
    if (!result || !node) return;

    let cancelled = false;

    (async () => {
      const Plotly = (await import("plotly.js-dist-min")).default as any;
      if (cancelled) return;

      const x = grid.xDistances;
      const y = grid.yDistances;

      const streamX: (number | null)[] = [];
      const streamY: (number | null)[] = [];
      for (const [[r1, c1], [r2, c2]] of result.streams.segments) {
        streamX.push(x[c1], x[c2], null);
        streamY.push(y[r1], y[r2], null);
      }

      Plotly.react(
        node,
        [
          // Elevation background. Hovering reads the position and height of any cell.
          {
            type: "heatmap",
            x,
            y,
            z: grid.elevations,
            colorscale: EARTH_SCALE,
            zmin: grid.minElevation ?? undefined,
            zmax: grid.maxElevation ?? undefined,
            colorbar: { title: { text: "Elevation (m)" }, thickness: 14, len: 0.7 },
            connectgaps: false,
            hovertemplate: "East %{x:.0f} m<br>North %{y:.0f} m<br>Elevation %{z:.1f} m<extra></extra>",
          },
          // Catchment overlay: the cells that drain to the outlet.
          {
            type: "heatmap",
            x,
            y,
            z: result.catchment.mask,
            colorscale: [
              [0, "rgba(0,0,0,0)"],
              [1, CATCHMENT],
            ],
            showscale: false,
            hoverinfo: "skip",
          },
          // Stream channels.
          {
            type: "scatter",
            mode: "lines",
            x: streamX,
            y: streamY,
            line: { color: STREAM, width: 2 },
            hoverinfo: "skip",
          },
          // Outlet.
          {
            type: "scatter",
            mode: "markers",
            x: [x[result.outlet.col]],
            y: [y[result.outlet.row]],
            marker: { size: 12, color: OUTLET, line: { color: "#000", width: 1 } },
            customdata: [result.outlet.elevation],
            hovertemplate: "Outlet<br>Elevation %{customdata:.2f} m<extra></extra>",
          },
        ],
        {
          // Fixed height, width from the frame. Equal scale on both axes, so the catchment is not stretched.
          autosize: true,
          height: PLOT_HEIGHT,
          margin: { l: 60, r: 10, t: 10, b: 50 },
          paper_bgcolor: "rgba(0,0,0,0)",
          plot_bgcolor: "rgba(0,0,0,0)",
          font: { color: "#cfd8dc" },
          showlegend: false,
          xaxis: { title: { text: "East (m)" }, fixedrange: true },
          yaxis: {
            title: { text: "North (m)" },
            scaleanchor: "x",
            scaleratio: 1,
            fixedrange: true,
          },
        },
        { responsive: false, displaylogo: false },
      );

      node.removeAllListeners?.("plotly_click");
      node.on("plotly_click", (event: any) => {
        const point = event.points?.[0];
        if (!point) return;

        const col = nearestIndex(grid.xDistances, Number(point.x));
        const row = nearestIndex(grid.yDistances, Number(point.y));

        if (grid.elevations[row]?.[col] == null) {
          setError("Choose a point inside the boundary.");
          return;
        }

        setError("");
        setOutlet({ row, col });
      });
    })().catch(() => {
      if (!cancelled) setError("The drainage plan could not be drawn.");
    });

    // Free the plot before its frame is replaced or removed.
    return () => {
      cancelled = true;
      import("plotly.js-dist-min").then((module) => (module.default as any).purge(node));
    };
  }, [result, grid]);

  return (
    <section style={{ display: "grid", gap: 12 }}>
      <span style={smallLabel}>Surface drainage</span>
      <p style={hint}>
        Streams and the catchment draining to an outlet, drawn over the elevation of the DEM above. Click inside the
        boundary on the plan to choose the outlet, or leave it automatic (the lowest point on the boundary edge).
      </p>

      <div style={{ display: "flex", gap: 10, alignItems: "end", flexWrap: "wrap" }}>
        <label style={{ fontSize: 12, display: "grid", gap: 4 }}>
          Minimum drainage area to form a stream (m²)
          <input
            value={minArea}
            onChange={(event) => setMinArea(event.target.value.replace(/[^\d.]/g, ""))}
            inputMode="decimal"
            style={{ ...field, width: 170 }}
          />
        </label>

        <button type="button" className="primary-button" style={smallButton} onClick={calculate} disabled={busy}>
          {busy ? "Calculating…" : "Calculate drainage"}
        </button>

        <span style={{ fontSize: 12, color: "var(--muted)" }}>
          Outlet: {outlet ? `row ${outlet.row}, column ${outlet.col} (chosen)` : "automatic"}
        </span>

        {outlet && (
          <button type="button" className="secondary-button" style={smallButton} onClick={() => setOutlet(null)}>
            Use automatic outlet
          </button>
        )}
      </div>

      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}

      {result && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10 }}>
            <div style={card}>
              <span style={smallLabel}>Outlet elevation</span>
              <strong>{result.outlet.elevation.toFixed(2)} m</strong>
            </div>
            <div style={card}>
              <span style={smallLabel}>Catchment area</span>
              <strong>
                {result.catchment.area_ha.toFixed(2)} ha ({result.catchment.area_m2.toLocaleString()} m²)
              </strong>
            </div>
            <div style={card}>
              <span style={smallLabel}>Stream network</span>
              <strong>
                {(result.streams.length_m / 1000).toFixed(2)} km in {result.streams.count.toLocaleString()} segments
              </strong>
            </div>
            <div style={card}>
              <span style={smallLabel}>Channel threshold</span>
              <strong>
                {result.threshold_m2.toLocaleString()} m² ({result.threshold_cells.toLocaleString()} cells)
              </strong>
            </div>
          </div>

          <Legend />

          {/* Fixed frame, sized once. The plot cannot grow it. */}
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

          {result.notes.map((note) => (
            <p key={note} style={hint}>
              {note}
            </p>
          ))}
        </>
      )}
    </section>
  );
}