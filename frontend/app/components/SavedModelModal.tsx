"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { LoadedLayer } from "../../lib/chartStore";
import {
  downloadGrid,
  downloadObj,
  gridFromLayer,
  type Gridding,
  type GridModel,
} from "../../lib/terrainModels";
import { Cesium3DModal } from "./Cesium3DModal";
import { inputStyle, messageOf, muted } from "./viewKit";

const GRIDDING_LABELS: Record<Gridding, string> = {
  kriging: "Kriging (recommended)",
  idw: "Inverse distance",
  linear: "Linear triangulation",
};

/**
 * Builds a 3D model from a saved chart and offers the 3D viewer and exports.
 * Grids are used directly; point layers are gridded on the server first.
 */
export function SavedModelModal({ layer, onClose }: { layer: LoadedLayer; onClose: () => void }) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  const isPoints = layer.kind === "points";

  const [gridding, setGridding] = useState<Gridding>("kriging");
  const [gridNodes, setGridNodes] = useState(120);
  const [grid, setGrid] = useState<GridModel | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [exaggeration, setExaggeration] = useState(1);
  const [showViewer, setShowViewer] = useState(false);

  // Escape closes, and the page behind stays still while the window is open.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  async function build() {
    setBusy(true);
    setError("");

    try {
      setGrid(await gridFromLayer(layer, gridding, gridNodes));
    } catch (failure) {
      setGrid(null);
      setError(messageOf(failure, "The model could not be built."));
    } finally {
      setBusy(false);
    }
  }

  // Grids and whole-chart files build straight away. Points wait for the gridding choice.
  useEffect(() => {
    if (!isPoints) build();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Summary of the model: size and height range (ignoring blank cells).
  let summary: { rows: number; cols: number; low: number; high: number; filled: number } | null = null;

  if (grid) {
    let low = Infinity;
    let high = -Infinity;
    let filled = 0;

    for (const row of grid.z) {
      for (const value of row) {
        if (typeof value === "number" && Number.isFinite(value)) {
          filled += 1;
          if (value < low) low = value;
          if (value > high) high = value;
        }
      }
    }

    summary = { rows: grid.ys.length, cols: grid.xs.length, low, high, filled };
  }

  const coverage = typeof grid?.checks?.coverage_percent === "number" ? (grid.checks.coverage_percent as number) : null;

  if (typeof document === "undefined") return null;

  return (
    <>
      {createPortal(
        <div
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeRef.current();
          }}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 2000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
            background: "rgba(4, 12, 18, 0.55)",
            backdropFilter: "blur(6px)",
            WebkitBackdropFilter: "blur(6px)",
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label={`3D model: ${layer.title}`}
            style={{
              width: "min(720px, 100%)",
              maxHeight: "92vh",
              overflowY: "auto",
              display: "grid",
              gap: 14,
              padding: 20,
              borderRadius: 16,
              border: "1px solid var(--border)",
              background: "var(--surface)",
              boxShadow: "var(--modal-shadow)",
            }}
          >
            {/* HEADER */}

            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
              <strong style={{ fontSize: 15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                3D model · {layer.title}
              </strong>

              <button
                type="button"
                aria-label="Close 3D model"
                onClick={() => closeRef.current()}
                style={{
                  marginLeft: "auto",
                  width: 34,
                  height: 34,
                  display: "grid",
                  placeItems: "center",
                  borderRadius: 8,
                  border: "1px solid var(--border)",
                  background: "transparent",
                  color: "inherit",
                  fontSize: 20,
                  lineHeight: 1,
                  cursor: "pointer",
                }}
              >
                ×
              </button>
            </div>

            {/* POINTS: choose how to grid them */}

            {isPoints && (
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "end" }}>
                <label style={{ display: "grid", gap: 4 }}>
                  <span style={{ fontSize: 11, color: "var(--muted)", textTransform: "uppercase" }}>Gridding</span>
                  <select
                    value={gridding}
                    onChange={(event) => setGridding(event.target.value as Gridding)}
                    style={inputStyle}
                  >
                    {(Object.keys(GRIDDING_LABELS) as Gridding[]).map((item) => (
                      <option key={item} value={item}>
                        {GRIDDING_LABELS[item]}
                      </option>
                    ))}
                  </select>
                </label>

                <label style={{ display: "grid", gap: 4 }}>
                  <span style={{ fontSize: 11, color: "var(--muted)", textTransform: "uppercase" }}>
                    Grid nodes per side
                  </span>
                  <input
                    type="number"
                    min={10}
                    max={400}
                    value={gridNodes}
                    onChange={(event) => setGridNodes(Number(event.target.value))}
                    style={{ ...inputStyle, width: 120 }}
                  />
                </label>

                <button type="button" className="primary-button" onClick={build} disabled={busy} style={{ fontSize: 12 }}>
                  {busy ? "Building…" : "Build model"}
                </button>
              </div>
            )}

            {busy && !isPoints && <small style={muted}>Building the model…</small>}

            {error && (
              <small role="alert" style={{ color: "#ff8a8a" }}>
                {error}
              </small>
            )}

            {/* SUMMARY */}

            {summary && (
              <div style={{ display: "grid", gap: 4, fontSize: 12 }}>
                <span>
                  {summary.cols} × {summary.rows} grid · {summary.filled.toLocaleString()} cells with values
                </span>
                <span style={muted}>
                  Elevation {summary.low.toLocaleString(undefined, { maximumFractionDigits: 2 })} to{" "}
                  {summary.high.toLocaleString(undefined, { maximumFractionDigits: 2 })} (Z units)
                  {coverage !== null ? ` · ${coverage}% of the area covered by data` : ""}
                </span>
              </div>
            )}

            {/* VIEW AND EXPORT */}

            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
              <button
                type="button"
                className="primary-button"
                onClick={() => setShowViewer(true)}
                disabled={!grid}
                style={{ fontSize: 12 }}
              >
                Open in 3D viewer
              </button>

              <button
                type="button"
                className="secondary-button"
                onClick={() => grid && downloadObj(grid, layer.title, exaggeration).catch((failure) => setError(messageOf(failure, "The OBJ file could not be exported.")))}
                disabled={!grid}
                style={{ fontSize: 12 }}
              >
                Export OBJ mesh
              </button>

              <button
                type="button"
                className="secondary-button"
                onClick={() => grid && downloadGrid(grid, layer.title, "asc").catch((failure) => setError(messageOf(failure, "The ASC file could not be exported.")))}
                disabled={!grid}
                style={{ fontSize: 12 }}
              >
                Export ASC grid
              </button>

              <button
                type="button"
                className="secondary-button"
                onClick={() => grid && downloadGrid(grid, layer.title, "grd").catch((failure) => setError(messageOf(failure, "The GRD file could not be exported.")))}
                disabled={!grid}
                style={{ fontSize: 12 }}
              >
                Export GRD grid
              </button>
            </div>

            <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12 }}>
              OBJ vertical exaggeration
              <input
                type="number"
                min={0.5}
                max={5}
                step={0.5}
                value={exaggeration}
                onChange={(event) => setExaggeration(Number(event.target.value))}
                style={{ ...inputStyle, width: 90 }}
              />
              <span style={muted}>1 keeps true scale. Use it for any figure you will measure.</span>
            </label>
          </section>
        </div>,
        document.body,
      )}

      {showViewer && grid && <Cesium3DModal grid={grid} epsg={32735} onClose={() => setShowViewer(false)} />}
    </>
  );
}