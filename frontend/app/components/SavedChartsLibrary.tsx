"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState, type ComponentType } from "react";
import { tidyLayout } from "../../lib/chartLayout";
import {
  deleteLayer,
  downloadLayer,
  listLayers,
  loadLayer,
  overlayTraces,
  type LoadedLayer,
  type SavedLayer,
} from "../../lib/chartStore";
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

type KindFilter = "all" | "figure" | "grid" | "points";

const KIND_LABEL: Record<string, string> = { figure: "Chart", grid: "Grid", points: "Points" };

/** Follows the app's light or dark theme, including changes made while the page is open. */
function useDarkTheme() {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const compute = () => {
      const attribute = document.documentElement.dataset.theme;
      setDark(attribute ? attribute === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches);
    };

    compute();
    const observer = new MutationObserver(compute);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);

  return dark;
}

/**
 * Lists every chart and layer saved to the account. Search and filter by type,
 * preview a chart, download the raw file, or delete it.
 */
export function SavedChartsLibrary() {
  const dark = useDarkTheme();
  const [layers, setLayers] = useState<SavedLayer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<KindFilter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [preview, setPreview] = useState<LoadedLayer | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);

  function refresh() {
    setLoading(true);
    setError("");

    listLayers()
      .then(setLayers)
      .catch((failure) => setError(messageOf(failure, "Could not load your saved charts.")))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();

    return layers.filter(
      (layer) =>
        (kind === "all" || layer.metadata.kind === kind) && layer.title.toLowerCase().includes(term),
    );
  }, [layers, kind, query]);

  async function open(layer: SavedLayer) {
    setSelectedId(layer.id);
    setPreview(null);
    setError("");
    setPreviewBusy(true);

    try {
      setPreview(await loadLayer(layer.id));
    } catch (failure) {
      setError(messageOf(failure, "This saved chart could not be opened."));
    } finally {
      setPreviewBusy(false);
    }
  }

  async function remove(layer: SavedLayer) {
    if (!window.confirm(`Delete "${layer.title}"? This cannot be undone.`)) return;

    try {
      await deleteLayer(layer.id);

      if (selectedId === layer.id) {
        setSelectedId(null);
        setPreview(null);
      }

      refresh();
    } catch (failure) {
      setError(messageOf(failure, "The chart could not be deleted."));
    }
  }

  async function download(layer: SavedLayer) {
    try {
      await downloadLayer(layer.id, `${layer.title}.${layer.metadata.format}`);
    } catch (failure) {
      setError(messageOf(failure, "Could not download this chart."));
    }
  }

  const selected = layers.find((layer) => layer.id === selectedId) ?? null;

  return (
    <section className="surface" style={{ padding: 22, display: "grid", gap: 16, minWidth: 0 }}>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <div>
          <strong style={{ fontSize: 15 }}>Saved charts</strong>
          <small style={{ ...muted, display: "block", marginTop: 4 }}>
            Every chart and layer you have saved. Select one to view it here.
          </small>
        </div>

        <button type="button" className="secondary-button" onClick={refresh} style={{ marginLeft: "auto" }}>
          Refresh
        </button>
      </div>

      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(240px, 300px) minmax(0, 1fr)",
          gap: 16,
          alignItems: "start",
        }}
      >
        {/* LIST */}

        <div style={{ display: "grid", gap: 10, minWidth: 0 }}>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by name"
            style={inputStyle}
          />

          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {(["all", "figure", "grid", "points"] as KindFilter[]).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setKind(item)}
                className={item === kind ? "primary-button" : "secondary-button"}
                style={{ padding: "4px 10px", fontSize: 11 }}
              >
                {item === "all" ? "All" : KIND_LABEL[item]}
              </button>
            ))}
          </div>

          {loading ? (
            <small style={muted}>Loading saved charts…</small>
          ) : layers.length === 0 ? (
            <small style={muted}>Nothing saved yet. Build a chart in Analytics, then press Save.</small>
          ) : visible.length === 0 ? (
            <small style={muted}>No saved charts match this search.</small>
          ) : (
            <div style={{ display: "grid", gap: 6, maxHeight: "70vh", overflowY: "auto", paddingRight: 4 }}>
              {visible.map((layer) => (
                <button
                  key={layer.id}
                  type="button"
                  onClick={() => open(layer)}
                  style={{
                    display: "grid",
                    gap: 4,
                    textAlign: "left",
                    padding: "10px 12px",
                    borderRadius: 8,
                    border: `1px solid ${layer.id === selectedId ? "#39b9b2" : "var(--border)"}`,
                    background: layer.id === selectedId ? "rgba(57,185,178,0.12)" : "transparent",
                    color: "inherit",
                    font: "inherit",
                    cursor: "pointer",
                    minWidth: 0,
                  }}
                >
                  <strong style={{ fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {layer.title}
                  </strong>
                  <small style={muted}>
                    {KIND_LABEL[layer.metadata.kind] ?? layer.metadata.kind} · .{layer.metadata.format}
                    {layer.created_at ? ` · ${new Date(layer.created_at).toLocaleDateString()}` : ""}
                  </small>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* PREVIEW */}

        <div style={{ display: "grid", gap: 12, minWidth: 0 }}>
          {!selected && <small style={muted}>Select a saved chart to view it.</small>}

          {selected && (
            <>
              <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                <strong style={{ fontSize: 14 }}>{selected.title}</strong>

                <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
                  <button type="button" className="secondary-button" onClick={() => download(selected)}>
                    Download
                  </button>
                  <button type="button" className="secondary-button" onClick={() => remove(selected)}>
                    Delete
                  </button>
                </div>
              </div>

              {previewBusy && <small style={muted}>Opening chart…</small>}

              {preview && (
                <div style={{ width: "100%", minWidth: 0 }}>
                  <Plot
                    key={preview.id}
                    data={overlayTraces(preview, dark)}
                    layout={{
                      ...tidyLayout(preview.kind === "figure" ? preview.figure.layout : {}, true, dark),
                      height: 560,
                    }}
                    config={{ responsive: true, displaylogo: false, displayModeBar: true }}
                    useResizeHandler
                    style={{ width: "100%" }}
                  />
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}