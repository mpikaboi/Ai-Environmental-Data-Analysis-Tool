"use client";

import { useEffect, useRef, useState } from "react";
import { inputStyle, messageOf, muted } from "./viewKit";
import {
  deleteLayer,
  downloadLayer,
  listLayers,
  loadLayer,
  overlayTraces,
  payloadFromFigure,
  saveLayer,
  type LayerFormat,
  type LoadedLayer,
  type SavedLayer,
} from "../../lib/chartStore";

const FORMATS: { value: LayerFormat; label: string }[] = [
  { value: "json", label: "Whole chart (.json)" },
  { value: "grd", label: "Surfer grid (.grd)" },
  { value: "asc", label: "ESRI grid (.asc)" },
  { value: "dat", label: "Points (.dat)" },
  { value: "csv", label: "Points (.csv)" },
];

export function SavedLayers({
  figureData,
  figureLayout,
  chartType,
  dark,
  onOverlay,
  onOpen,
}: {
  figureData: unknown[];
  figureLayout: Record<string, unknown>;
  chartType: string;
  dark: boolean;
  onOverlay: (traces: unknown[]) => void;
  onOpen: (layer: LoadedLayer) => void;
}) {
  const [layers, setLayers] = useState<SavedLayer[]>([]);
  const [title, setTitle] = useState("");
  const [format, setFormat] = useState<LayerFormat>("json");
  const [active, setActive] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const cache = useRef<Record<string, LoadedLayer>>({});

  function refresh() {
    listLayers()
      .then(setLayers)
      .catch((failure) => setError(messageOf(failure, "Could not load the saved layers.")));
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Loads each ticked layer once, then draws all of them over the current chart.
  useEffect(() => {
    let current = true;

    (async () => {
      const traces: unknown[] = [];

      for (const id of active) {
        if (!cache.current[id]) cache.current[id] = await loadLayer(id);
        traces.push(...overlayTraces(cache.current[id], dark));
      }

      if (current) onOverlay(traces);
    })().catch((failure) => {
      if (current) setError(messageOf(failure, "A saved layer could not be loaded."));
    });

    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, dark]);

  async function save() {
    setError("");
    setMessage("");
    setBusy(true);

    try {
      const name = title.trim() || `${chartType} chart`;
      const saved = await saveLayer(payloadFromFigure(figureData, figureLayout, name, format));
      setTitle("");
      setMessage(`Saved "${saved.title}".`);
      refresh();
    } catch (failure) {
      setError(messageOf(failure, "The layer could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  async function open(layer: SavedLayer) {
    setError("");

    try {
      if (!cache.current[layer.id]) cache.current[layer.id] = await loadLayer(layer.id);
      onOpen(cache.current[layer.id]);
    } catch (failure) {
      setError(messageOf(failure, "The chart could not be opened."));
    }
  }

  function toggle(id: string) {
    setActive((previous) => (previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id]));
  }

  async function remove(layer: SavedLayer) {
    if (!window.confirm(`Delete "${layer.title}"? This cannot be undone.`)) return;

    try {
      await deleteLayer(layer.id);
      delete cache.current[layer.id];
      setActive((previous) => previous.filter((item) => item !== layer.id));
      refresh();
    } catch (failure) {
      setError(messageOf(failure, "The layer could not be deleted."));
    }
  }

  async function download(layer: SavedLayer) {
    try {
      await downloadLayer(layer.id, `${layer.title}.${layer.metadata.format}`);
    } catch (failure) {
      setError(messageOf(failure, "Could not download this layer."));
    }
  }

  return (
    <div style={{ display: "grid", gap: 12, padding: 14, borderRadius: 10, border: "1px solid var(--border)" }}>
      <strong style={{ fontSize: 13 }}>Saved charts and layers</strong>
      <small style={muted}>
        Save the chart on screen. Open a saved chart to show it again, or tick saved layers to draw them over the current chart.
        Layers keep a transparent background.
      </small>

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <input
          value={title}
          placeholder="Name"
          onChange={(event) => setTitle(event.target.value)}
          style={{ ...inputStyle, minWidth: 220 }}
        />
        <select value={format} onChange={(event) => setFormat(event.target.value as LayerFormat)} style={inputStyle}>
          {FORMATS.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
        <button type="button" className="primary-button" onClick={save} disabled={busy || figureData.length === 0}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>

      {message && <small style={{ color: "#39b9b2" }}>{message}</small>}

      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}

      {layers.length === 0 ? (
        <small style={muted}>Nothing saved yet.</small>
      ) : (
        <div style={{ display: "grid", gap: 8 }}>
          {layers.map((layer) => (
            <div
              key={layer.id}
              style={{
                display: "flex",
                gap: 12,
                alignItems: "center",
                flexWrap: "wrap",
                padding: "8px 10px",
                border: "1px solid var(--border)",
                borderRadius: 8,
              }}
            >
              <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, flex: 1, minWidth: 200 }}>
                <input type="checkbox" checked={active.includes(layer.id)} onChange={() => toggle(layer.id)} />
                <span>{layer.title}</span>
              </label>

              <small style={muted}>
                {layer.metadata.kind} · .{layer.metadata.format} · {(layer.metadata.count ?? 0).toLocaleString()}
              </small>

              {layer.metadata.kind === "figure" && (
                <button type="button" className="secondary-button" onClick={() => open(layer)}>
                  Open
                </button>
              )}
              <button type="button" className="secondary-button" onClick={() => download(layer)}>
                Download
              </button>
              <button type="button" className="secondary-button" onClick={() => remove(layer)} aria-label={`Delete ${layer.title}`}>
                Delete
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}