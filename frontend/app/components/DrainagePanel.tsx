"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */

import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { DemGrid } from "../../lib/demGrid";
import { runDrainage, type DrainageResult } from "../../lib/hydrology";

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

  // Draw the catchment, the streams and the outlet on a plan view. Clicking chooses the outlet.
  useEffect(() => {
    const node = plotRef.current;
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
          {
            type: "heatmap",
            x,
            y,
            z: result.catchment.mask,
            colorscale: [
              [0, "rgba(0,0,0,0)"],
              [1, "rgba(0,240,192,0.35)"],
            ],
            showscale: false,
            hoverinfo: "skip",
          },
          {
            type: "scatter",
            mode: "lines",
            x: streamX,
            y: streamY,
            line: { color: "#1e90ff", width: 2 },
            hoverinfo: "skip",
          },
          {
            type: "scatter",
            mode: "markers",
            x: [x[result.outlet.col]],
            y: [y[result.outlet.row]],
            marker: { size: 12, color: "#ffb84d", line: { color: "#000", width: 1 } },
            customdata: [result.outlet.elevation],
            hovertemplate: "Outlet<br>Elevation %{customdata:.2f} m<extra></extra>",
          },
        ],
        {
          height: 460,
          margin: { l: 60, r: 10, t: 10, b: 50 },
          paper_bgcolor: "rgba(0,0,0,0)",
          plot_bgcolor: "rgba(0,0,0,0)",
          font: { color: "#cfd8dc" },
          showlegend: false,
          xaxis: { title: { text: "East (m)" } },
          yaxis: { title: { text: "North (m)" } },
        },
        { responsive: true, displaylogo: false },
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

    return () => {
      cancelled = true;
    };
  }, [result, grid]);

  return (
    <section style={{ display: "grid", gap: 12 }}>
      <span style={smallLabel}>Surface drainage</span>
      <p style={hint}>
        Streams and catchments from the DEM above. Click the plan view to choose an outlet, or leave it automatic
        (the lowest point on the boundary edge).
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

          <div ref={plotRef} style={{ width: "100%", border: "1px solid var(--border)", borderRadius: 12 }} />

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