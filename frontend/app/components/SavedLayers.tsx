"use client";

import { useEffect, useState } from "react";
import { inputStyle, messageOf, muted } from "./viewKit";
import {
  deleteLayer,
  downloadLayer,
  listLayers,
  loadLayer,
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
  figureFrames,
  figureLayout,
  chartType,
  savedVersion,
  onOpen,
  onModel,
  onDeleted,
}: {
  figureData: unknown[];
  figureFrames?: unknown[];
  figureLayout: Record<string, unknown>;
  chartType: string;
  savedVersion: number;
  onOpen: (layer: LoadedLayer) => void;
  onModel: (layer: LoadedLayer) => void;
  onDeleted: (id: string) => void;
}) {
  const [layers, setLayers] = useState<SavedLayer[]>([]);
  const [title, setTitle] = useState("");
  const [format, setFormat] = useState<LayerFormat>("json");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  function refresh() {
    listLayers()
      .then(setLayers)
      .catch((failure) => setError(messageOf(failure, "Could not load the saved charts.")));
  }

  // Reload on first show, and whenever a chart is saved from the modal.
  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedVersion]);

  async function save() {
    setError("");
    setMessage("");
    setBusy(true);

    try {
      const name = title.trim() || `${chartType} chart`;
      const payload = payloadFromFigure(figureData, figureLayout, name, format, figureFrames);
      const saved = await saveLayer(payload);
      setTitle("");
      setMessage(`Saved "${saved.title}".`);
      refresh();
    } catch (failure) {
      setError(messageOf(failure, "The chart could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  async function open(layer: SavedLayer) {
    setError("");

    try {
      onOpen(await loadLayer(layer.id));
    } catch (failure) {
      setError(messageOf(failure, "The chart could not be opened."));
    }
  }

  async function model(layer: SavedLayer) {
    setError("");

    try {
      onModel(await loadLayer(layer.id));
    } catch (failure) {
      setError(messageOf(failure, "The saved chart could not be loaded."));
    }
  }

  async function remove(layer: SavedLayer) {
    if (!window.confirm(`Delete "${layer.title}"? This cannot be undone.`)) return;

    try {
      await deleteLayer(layer.id);
      onDeleted(layer.id);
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

  return (
    <div style={{ display: "grid", gap: 12, padding: 14, borderRadius: 10, border: "1px solid var(--border)" }}>
      <strong style={{ fontSize: 13 }}>Saved charts</strong>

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
              <span style={{ flex: 1, minWidth: 160, fontSize: 13 }}>{layer.title}</span>

              <small style={muted}>
                {layer.metadata.kind} · .{layer.metadata.format}
                {layer.metadata.count ? ` · ${layer.metadata.count.toLocaleString()}` : ""}
              </small>

              {layer.metadata.kind === "figure" && (
                <button type="button" className="secondary-button" onClick={() => open(layer)}>
                  Open
                </button>
              )}

              <button
                type="button"
                className="secondary-button"
                onClick={() => model(layer)}
                title="Build a 3D model from this saved chart"
              >
                3D model
              </button>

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