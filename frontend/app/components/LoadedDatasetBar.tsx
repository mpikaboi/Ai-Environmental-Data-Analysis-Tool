"use client";

import { removeActiveDataset, useActiveDataset } from "../../lib/datasetStore";

/** Shows the dataset loaded for analytics or the chat, on every page, until it is removed. */
export function LoadedDatasetBar() {
  const dataset = useActiveDataset();

  if (!dataset) return null;

  return (
    <div
      role="status"
      aria-label="Loaded dataset"
      className="solid-panel"
      style={{
        position: "fixed",
        top: 76,
        right: 20,
        zIndex: 900,
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "8px 10px 8px 14px",
        borderRadius: 12,
        border: "1px solid #39b9b2",
        boxShadow: "var(--modal-shadow)",
        fontSize: 12,
        maxWidth: "min(420px, calc(100vw - 40px))",
      }}
    >
      <span style={{ color: "#39b9b2" }}>●</span>

      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}>
        Loaded: <strong>{dataset.fileName || "dataset"}</strong>
        {dataset.sheet ? ` · ${dataset.sheet}` : ""}
      </span>

      <button
        type="button"
        aria-label="Remove loaded dataset"
        className="secondary-button"
        onClick={removeActiveDataset}
        style={{ padding: "3px 9px", fontSize: 11 }}
      >
        Remove
      </button>
    </div>
  );
}