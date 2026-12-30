"use client";

import { useEffect, useState, type CSSProperties } from "react";
import type { StoredFile } from "../../lib/db";
import { fileFromLibrary, listGlobeFiles } from "../../lib/geoFiles";
import { dangerButton, messageOf } from "./viewKit";

type Props = {
  open: boolean;
  onClose: () => void;
  onLoad: (file: File) => Promise<void>;
};

const smallButton: CSSProperties = { fontSize: 12, padding: "5px 10px" };
const hint: CSSProperties = { margin: 0, fontSize: 12, color: "var(--muted)" };

/** A side panel listing your saved KML, KMZ, GeoJSON and CSV files, each with a Load button. */
export function FilesSideModal({ open, onClose, onLoad }: Props) {
  const [files, setFiles] = useState<StoredFile[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;

    setLoading(true);
    setError("");

    listGlobeFiles()
      .then(setFiles)
      .catch((failure) => setError(messageOf(failure, "Could not load your files.")))
      .finally(() => setLoading(false));
  }, [open]);

  if (!open) return null;

  async function load(stored: StoredFile) {
    setBusyId(stored.id);
    setError("");

    try {
      const file = await fileFromLibrary(stored);
      await onLoad(file);
    } catch (failure) {
      setError(messageOf(failure, `Could not load ${stored.name}.`));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <div
        onClick={onClose}
        style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.35)", zIndex: 40 }}
      />

      <aside
        role="dialog"
        aria-label="Load from files"
        style={{
          position: "fixed",
          top: 0,
          right: 0,
          bottom: 0,
          width: 380,
          maxWidth: "92vw",
          zIndex: 50,
          background: "var(--surface)",
          borderLeft: "1px solid var(--border)",
          boxShadow: "var(--modal-shadow)",
          padding: 16,
          display: "grid",
          gap: 12,
          alignContent: "start",
          overflowY: "auto",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <strong>Load from files</strong>
          <button type="button" className="secondary-button" style={smallButton} onClick={onClose}>
            Close
          </button>
        </div>

        <p style={hint}>Only KML, KMZ, GeoJSON and CSV files with coordinates are listed.</p>

        {error && (
          <div className="inline-error" role="alert">
            {error}
          </div>
        )}

        {loading && <p style={hint}>Loading your files…</p>}

        {!loading && files.length === 0 && (
          <p style={hint}>No globe files saved yet. Use Attach, then Upload from device.</p>
        )}

        {files.map((stored) => (
          <div
            key={stored.id}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              padding: 8,
              border: "1px solid var(--border)",
              borderRadius: 8,
            }}
          >
            <span style={{ fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}>
              {stored.name}
            </span>
            <button
              type="button"
              className="primary-button"
              style={smallButton}
              disabled={busyId === stored.id}
              onClick={() => void load(stored)}
            >
              {busyId === stored.id ? "Loading…" : "Load"}
            </button>
          </div>
        ))}
      </aside>
    </>
  );
}