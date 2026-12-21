"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, type ComponentType } from "react";
import { createPortal } from "react-dom";
import { tidyLayout } from "../../lib/chartLayout";
import type { LoadedLayer } from "../../lib/chartStore";
import { muted } from "./viewKit";

// The Plotly engine is loaded only when a chart is shown.
const Plot = dynamic(
  async () => {
    // @ts-ignore - plotly.js-dist-min ships without type declarations
    const Plotly = (await import("plotly.js-dist-min")).default;
    // @ts-ignore - the factory has no type declarations in this setup
    const factory = (await import("react-plotly.js/factory")).default;
    return factory(Plotly);
  },
  { ssr: false, loading: () => <small style={muted}>Loading the chart engine…</small> },
) as unknown as ComponentType<Record<string, unknown>>;

type FigureLayer = Extract<LoadedLayer, { kind: "figure" }>;

/**
 * A saved chart shown as a centred modal over a blurred background.
 * It is drawn into document.body, so no parent panel can clip or hide it.
 */
export function OpenedChartModal({
  layer,
  layerTraces,
  loadedLayers,
  legend,
  dark,
  onClose,
  onAddLayer,
  onRemoveLayer,
}: {
  layer: FigureLayer;
  layerTraces: unknown[];
  loadedLayers: LoadedLayer[];
  legend: boolean;
  dark: boolean;
  onClose: () => void;
  onAddLayer: (id: string) => void;
  onRemoveLayer: (id: string) => void;
}) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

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

  if (typeof document === "undefined") return null;

  return createPortal(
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
        aria-label={`Saved chart: ${layer.title}`}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes("text/layer-id")) event.preventDefault();
        }}
        onDrop={(event) => {
          const id = event.dataTransfer.getData("text/layer-id");
          if (id) onAddLayer(id);
        }}
        style={{
          width: "min(1180px, 100%)",
          maxHeight: "92vh",
          overflowY: "auto",
          display: "grid",
          gap: 12,
          padding: 20,
          borderRadius: 16,
          border: "1px solid var(--border)",
          background: "var(--surface)",
          boxShadow: "var(--modal-shadow)",
          minWidth: 0,
        }}
      >
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <strong style={{ fontSize: 15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {layer.title}
          </strong>

          <button
            type="button"
            aria-label="Close saved chart"
            onClick={() => closeRef.current()}
            style={{
              marginLeft: "auto",
              width: 34,
              height: 34,
              flex: "0 0 34px",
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

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <small style={muted}>Layers on this chart:</small>

          {loadedLayers.length === 0 && (
            <small style={muted}>None yet. Drag a saved layer here, or press + Add to chart in the list.</small>
          )}

          {loadedLayers.map((item) => (
            <span
              key={item.id}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "3px 6px 3px 10px",
                borderRadius: 14,
                border: "1px solid #39b9b2",
                background: "rgba(57, 185, 178, 0.12)",
                fontSize: 12,
              }}
            >
              {item.title}
              <button
                type="button"
                aria-label={`Remove ${item.title} from this chart`}
                onClick={() => onRemoveLayer(item.id)}
                style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", fontSize: 14, lineHeight: 1 }}
              >
                ×
              </button>
            </span>
          ))}
        </div>

        <div style={{ width: "100%", minWidth: 0 }}>
          <Plot
            key={layer.id}
            data={[...layer.figure.data, ...layerTraces]}
            frames={layer.figure.frames ?? []}
            layout={{ ...tidyLayout(layer.figure.layout, legend, dark), height: 620 }}
            config={{ responsive: true, displaylogo: false, displayModeBar: true, modeBarButtonsToRemove: ["lasso2d", "select2d"] }}
            useResizeHandler
            style={{ width: "100%" }}
          />
        </div>
      </section>
    </div>,
    document.body,
  );
}