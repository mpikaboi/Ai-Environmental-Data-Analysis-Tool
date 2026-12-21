"use client";

import { useState } from "react";
import { exportLayer, payloadFromFigure, saveLayer, type LayerFormat } from "../../lib/chartStore";
import { chartSummary, chartToPngFile, sendChartToChat } from "../../lib/chartForChat";
import { inputStyle, messageOf, muted } from "./viewKit";

type ExportFormat = LayerFormat | "png" | "svg";

const DATA_FORMATS: { value: ExportFormat; label: string }[] = [
  { value: "json", label: "Chart (.json)" },
  { value: "grd", label: "Grid (.grd)" },
  { value: "asc", label: "Grid (.asc)" },
  { value: "dat", label: "Points (.dat)" },
  { value: "csv", label: "Points (.csv)" },
  { value: "png", label: "Image (.png)" },
  { value: "svg", label: "Vector (.svg)" },
];

/**
 * Saves the chart to the library, exports it as a file, or sends it to the AI chat.
 * Every action reports what happened, so nothing fails silently.
 */
export function ExportChartBar({
  data,
  layout,
  frames,
  defaultName,
  layerTitles = [],
  onSaved,
  onSendToChat,
}: {
  data: unknown[];
  layout: Record<string, unknown>;
  frames: unknown[];
  defaultName: string;
  layerTitles?: string[];
  onSaved: () => void;
  onSendToChat?: () => void;
}) {
  const [name, setName] = useState(defaultName);
  const [format, setFormat] = useState<ExportFormat>("json");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const title = name.trim() || defaultName;
  const isImage = format === "png" || format === "svg";

  async function save() {
    setBusy(true);
    setNote(null);

    try {
      if (isImage) {
        throw new Error("Images can be exported but not saved to the library.");
      }

      const saved = await saveLayer(payloadFromFigure(data, layout, title, format as LayerFormat, frames));
      setNote({ kind: "ok", text: `Saved "${saved.title}".` });
      onSaved();
    } catch (failure) {
      setNote({ kind: "error", text: messageOf(failure, "The chart could not be saved.") });
    } finally {
      setBusy(false);
    }
  }

  async function exportFile() {
    setBusy(true);
    setNote(null);

    try {
      if (isImage) {
        if (format !== "png") throw new Error("SVG export is not available yet. Choose PNG.");

        const file = await chartToPngFile(data, layout, frames, title);
        const url = URL.createObjectURL(file);
        const link = document.createElement("a");

        link.href = url;
        link.download = `${title}.png`;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else {
        await exportLayer(
          payloadFromFigure(data, layout, title, format as LayerFormat, frames),
          `${title}.${format}`,
        );
      }

      setNote({ kind: "ok", text: `Exported ${title}.${format}.` });
    } catch (failure) {
      setNote({ kind: "error", text: messageOf(failure, "The file could not be exported.") });
    } finally {
      setBusy(false);
    }
  }

  async function sendToChat() {
    setBusy(true);
    setNote({ kind: "ok", text: "Preparing the chart for the chat…" });

    try {
      const file = await chartToPngFile(data, layout, frames, title);
      const summary = chartSummary(title, data, layerTitles);

      sendChartToChat({ file, prompt: `${summary}\n\nQuestion: ` });
      setNote({ kind: "ok", text: "Sent. Opening the AI chat with the chart attached." });
      onSendToChat?.();
    } catch (failure) {
      setNote({ kind: "error", text: messageOf(failure, "The chart could not be sent to the chat.") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      style={{
        display: "flex",
        gap: 8,
        alignItems: "center",
        flexWrap: "wrap",
        padding: "8px 10px",
        borderRadius: 8,
        border: "1px solid var(--border)",
      }}
    >
      <small style={{ ...muted, whiteSpace: "nowrap" }}>Save / export</small>

      <input
        value={name}
        placeholder="File name"
        onChange={(event) => setName(event.target.value)}
        style={{ ...inputStyle, minWidth: 180, padding: "6px 8px", fontSize: 12 }}
      />

      <select
        value={format}
        onChange={(event) => setFormat(event.target.value as ExportFormat)}
        style={{ ...inputStyle, padding: "6px 8px", fontSize: 12 }}
      >
        {DATA_FORMATS.map((item) => (
          <option key={item.value} value={item.value}>
            {item.label}
          </option>
        ))}
      </select>

      <button
        type="button"
        className="primary-button"
        onClick={save}
        disabled={busy || isImage}
        style={{ padding: "6px 10px", fontSize: 12 }}
      >
        {busy ? "Working…" : "Save to library"}
      </button>

      <button
        type="button"
        className="secondary-button"
        onClick={exportFile}
        disabled={busy}
        style={{ padding: "6px 10px", fontSize: 12 }}
      >
        Export
      </button>

      {onSendToChat && (
        <button
          type="button"
          className="secondary-button"
          onClick={sendToChat}
          disabled={busy}
          style={{ padding: "6px 10px", fontSize: 12 }}
        >
          Send to AI chat
        </button>
      )}

      {note && (
        <small
          role="status"
          style={{
            color: note.kind === "ok" ? "#39b9b2" : "#ff8a8a",
            marginLeft: "auto",
          }}
        >
          {note.text}
        </small>
      )}
    </div>
  );
}