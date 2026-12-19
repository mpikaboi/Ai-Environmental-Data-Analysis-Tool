"use client";

import { DataExplorer } from "./DataExplorer";
import { setActiveDataset } from "../../lib/datasetStore";

/**
 * A side panel that opens the Data Explorer beside the Analytics Studio. Its load button reads
 * "Load into analytics", and Maximize opens the full Data Explorer page.
 */
export function DatasetDrawer({
  fileId,
  onClose,
  onHoverChange,
  onMaximize,
}: {
  fileId: string;
  onClose: () => void;
  onHoverChange: (inside: boolean) => void;
  onMaximize: (fileId: string) => void;
}) {
  return (
    <aside
      role="dialog"
      aria-label="Data Explorer"
      className="solid-panel"
      onMouseEnter={() => onHoverChange(true)}
      onMouseLeave={() => onHoverChange(false)}
      style={{
        position: "fixed",
        top: 0,
        right: 0,
        bottom: 0,
        zIndex: 1100,
        width: "min(820px, 100vw)",
        display: "flex",
        flexDirection: "column",
        borderLeft: "1px solid var(--border)",
        boxShadow: "var(--modal-shadow)",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "12px 16px",
          borderBottom: "1px solid var(--border)",
        }}
      >
        <strong style={{ fontSize: 14 }}>Data Explorer</strong>

        <button
          type="button"
          className="secondary-button"
          onClick={() => onMaximize(fileId)}
          style={{ marginLeft: "auto", padding: "5px 12px", fontSize: 12 }}
        >
          ⤢ Maximize
        </button>

        <button
          type="button"
          className="section-symbol"
          aria-label="Close Data Explorer panel"
          onClick={onClose}
        >
          ×
        </button>
      </div>

      <div style={{ flex: "1 1 0", minHeight: 0, overflowY: "auto" }}>
        {/* The key makes the explorer open the newly chosen dataset. */}
        <DataExplorer
          key={fileId}
          startFileId={fileId}
          mode="analytics"
          onLoadIntoAnalytics={(target) => setActiveDataset(target)}
          onBack={onClose}
        />
      </div>
    </aside>
  );
}