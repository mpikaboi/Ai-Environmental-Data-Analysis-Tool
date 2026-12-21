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
  active,
  onToggle,
  onOpen,
}: {
  figureData: unknown[];
  figureFrames?: unknown[];
  figureLayout: Record<string, unknown>;
  chartType: string;
  active: string[];
  onToggle: (id: string) => void;
  onOpen: (layer: LoadedLayer) => void;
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
      .catch((failure) => setError(messageOf(failure, "Could not load the saved layers.")));
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
      setError(messageOf(failure, "The layer could not be saved."));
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

  async function remove(layer: SavedLayer) {
    if (!window.confirm(`Delete "${layer.title}"? This cannot be undone.`)) return;

    try {
      await deleteLayer(layer.id);
      if (active.includes(layer.id)) onToggle(layer.id);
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
      <div style={{ display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap" }}>
        <strong style={{ fontSize: 13 }}>Saved charts and layers</strong>
        <small style={muted}>Drag a row onto an open chart, or press + Add to chart.</small>
      </div>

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
          {layers.map((layer) => {
            const on = active.includes(layer.id);

            return (
              <div
                key={layer.id}
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.setData("text/layer-id", layer.id);
                  event.dataTransfer.effectAllowed = "copy";
                }}
                style={{
                  display: "flex",
                  gap: 12,
                  alignItems: "center",
                  flexWrap: "wrap",
                  padding: "8px 10px",
                  border: `1px solid ${on ? "#39b9b2" : "var(--border)"}`,
                  borderRadius: 8,
                  cursor: "grab",
                }}
              >
                <span aria-hidden style={{ color: "var(--muted)", fontSize: 14 }}>
                  ⠿
                </span>

                <span style={{ flex: 1, minWidth: 160, fontSize: 13 }}>{layer.title}</span>

                <small style={muted}>
                  {layer.metadata.kind} · .{layer.metadata.format}
                  {layer.metadata.count ? ` · ${layer.metadata.count.toLocaleString()}` : ""}
                </small>

                <button
                  type="button"
                  className={on ? "primary-button" : "secondary-button"}
                  onClick={() => onToggle(layer.id)}
                  style={{ padding: "5px 10px", fontSize: 12 }}
                >
                  {on ? "✓ On chart" : "＋ Add to chart"}
                </button>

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
            );
          })}
        </div>
      )}
    </div>
  );
}