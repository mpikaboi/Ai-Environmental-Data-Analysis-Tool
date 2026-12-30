"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { createPortal } from "react-dom";
import { tidyLayout } from "../../lib/chartLayout";
import { listLayers, overlayTraces, type LoadedLayer, type SavedLayer } from "../../lib/chartStore";
import { applyHidden, listPoints } from "../../lib/pointSelection";
import { ExportChartBar } from "./ExportChartBar";
import { inputStyle, messageOf, muted } from "./viewKit";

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

const CHART_HEIGHT = 560;

/**
 * A saved chart shown as a centred modal over a blurred background.
 * The dialog keeps a fixed size: the header and save bar stay in place, and only the body scrolls.
 */
export function OpenedChartModal({
  layer,
  loadedLayers,
  activeIds,
  legend,
  dark,
  onClose,
  onAddLayer,
  onRemoveLayer,
  onSaved,
  onSendToChat,
}: {
  layer: FigureLayer;
  loadedLayers: LoadedLayer[];
  activeIds: string[];
  legend: boolean;
  dark: boolean;
  onClose: () => void;
  onAddLayer: (id: string) => void;
  onRemoveLayer: (id: string) => void;
  onSaved: () => void;
  onSendToChat?: () => void;
}) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  const [saved, setSaved] = useState<SavedLayer[]>([]);
  const [choice, setChoice] = useState("");
  const [error, setError] = useState("");

  const [hidden, setHidden] = useState<string[]>([]);
  const [showPoints, setShowPoints] = useState(false);
  const [search, setSearch] = useState("");

  useEffect(() => {
    listLayers()
      .then(setSaved)
      .catch((failure) => setError(messageOf(failure, "Could not load the saved charts.")));
  }, []);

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

  const hiddenSet = useMemo(() => new Set(hidden), [hidden]);

  // Every point on the chart: the chart's own points, then the points of each added layer.
  const groups = useMemo(
    () => [
      { prefix: "base", name: layer.title, data: layer.figure.data },
      ...loadedLayers.map((item) => ({
        prefix: `layer:${item.id}`,
        name: item.title,
        data: overlayTraces(item, dark),
      })),
    ],
    [layer, loadedLayers, dark],
  );

  const entries = useMemo(() => listPoints(groups), [groups]);

  const shownEntries = useMemo(() => {
    const term = search.trim().toLowerCase();

    return entries.filter(
      (entry) => !term || entry.label.toLowerCase().includes(term) || entry.group.toLowerCase().includes(term),
    );
  }, [entries, search]);

  const hiddenCount = entries.filter((entry) => hiddenSet.has(entry.key)).length;

  // The chart drawn with the hidden points removed. This is what gets saved, exported or sent to the chat.
  const data = useMemo(
    () => [
      ...applyHidden(layer.figure.data, "base", hiddenSet),
      ...loadedLayers.flatMap((item) => applyHidden(overlayTraces(item, dark), `layer:${item.id}`, hiddenSet)),
    ],
    [layer, loadedLayers, dark, hiddenSet],
  );

  const composedLayout = useMemo(
    () => ({ ...tidyLayout(layer.figure.layout, legend, dark), height: CHART_HEIGHT }),
    [layer, legend, dark],
  );

  function togglePoint(key: string) {
    setHidden((previous) => (previous.includes(key) ? previous.filter((item) => item !== key) : [...previous, key]));
  }

  function showAll() {
    setHidden([]);
  }

  function hideAll() {
    setHidden(entries.map((entry) => entry.key));
  }

  // Saved charts that can still be added: not this one, and not already on the chart.
  const choices = saved.filter((item) => item.id !== layer.id && !activeIds.includes(item.id));

  function add() {
    if (!choice) return;
    onAddLayer(choice);
    setChoice("");
  }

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
        style={{
          width: "min(1180px, 100%)",
          height: "min(92vh, 980px)",
          display: "flex",
          flexDirection: "column",
          gap: 12,
          padding: 20,
          borderRadius: 16,
          border: "1px solid var(--border)",
          background: "var(--surface)",
          boxShadow: "var(--modal-shadow)",
          minWidth: 0,
          overflow: "hidden",
        }}
      >
        {/* FIXED HEADER: title, close, save bar */}

        <div style={{ display: "flex", gap: 10, alignItems: "center", flex: "0 0 auto" }}>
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

        <div style={{ flex: "0 0 auto" }}>
          <ExportChartBar
            data={data}
            layout={composedLayout}
            frames={layer.figure.frames ?? []}
            defaultName={layer.title}
            layerTitles={loadedLayers.map((item) => item.title)}
            onSaved={onSaved}
            onSendToChat={onSendToChat}
          />
        </div>

        {/* SCROLLING BODY: layers, points, chart */}

        <div style={{ flex: "1 1 auto", minHeight: 0, overflowY: "auto", display: "grid", gap: 12, paddingRight: 4 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <select
              value={choice}
              onChange={(event) => setChoice(event.target.value)}
              disabled={choices.length === 0}
              style={{ ...inputStyle, minWidth: 280 }}
            >
              <option value="">{choices.length ? "Choose a saved chart to add…" : "No other saved charts to add"}</option>
              {choices.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title} · {item.metadata.kind} · .{item.metadata.format}
                </option>
              ))}
            </select>

            <button type="button" className="primary-button" onClick={add} disabled={!choice}>
              Add chart
            </button>

            {error && (
              <small role="alert" style={{ color: "#ff8a8a" }}>
                {error}
              </small>
            )}
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <small style={muted}>Layers on this chart:</small>

            {loadedLayers.length === 0 && <small style={muted}>None yet.</small>}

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
                  style={{
                    background: "none",
                    border: "none",
                    color: "inherit",
                    cursor: "pointer",
                    fontSize: 14,
                    lineHeight: 1,
                  }}
                >
                  ×
                </button>
              </span>
            ))}
          </div>

          <div style={{ display: "grid", gap: 10, padding: 12, borderRadius: 10, border: "1px solid var(--border)" }}>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <button
                type="button"
                className="secondary-button"
                onClick={() => setShowPoints((open) => !open)}
                aria-expanded={showPoints}
                style={{ fontSize: 12 }}
              >
                {showPoints ? "▾" : "▸"} Points ({entries.length - hiddenCount} shown of {entries.length})
              </button>

              {hiddenCount > 0 && <small style={muted}>{hiddenCount} hidden</small>}
            </div>

            {showPoints && (
              <>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Filter by name or group"
                    style={{ ...inputStyle, minWidth: 220 }}
                  />
                  <button type="button" className="secondary-button" onClick={showAll} style={{ fontSize: 12 }}>
                    Show all
                  </button>
                  <button type="button" className="secondary-button" onClick={hideAll} style={{ fontSize: 12 }}>
                    Hide all
                  </button>
                </div>

                {entries.length === 0 ? (
                  <small style={muted}>This chart has no points to select.</small>
                ) : (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))",
                      gap: 6,
                      maxHeight: 180,
                      overflowY: "auto",
                    }}
                  >
                    {shownEntries.map((entry) => (
                      <label
                        key={entry.key}
                        style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12, minWidth: 0 }}
                      >
                        <input
                          type="checkbox"
                          checked={!hiddenSet.has(entry.key)}
                          onChange={() => togglePoint(entry.key)}
                        />
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {entry.label}
                        </span>
                        <small style={{ ...muted, marginLeft: "auto", whiteSpace: "nowrap" }}>{entry.group}</small>
                      </label>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          {/* THE CHART: fixed height, so the dialog never changes size */}

          <div style={{ width: "100%", minWidth: 0, height: CHART_HEIGHT, flex: "0 0 auto" }}>
            <Plot
              key={layer.id}
              data={data}
              frames={layer.figure.frames ?? []}
              layout={composedLayout}
              config={{
                responsive: true,
                displaylogo: false,
                displayModeBar: true,
                modeBarButtonsToRemove: ["lasso2d", "select2d"],
              }}
              useResizeHandler
              style={{ width: "100%", height: CHART_HEIGHT }}
            />
          </div>
        </div>
      </section>
    </div>,
    document.body,
  );
}