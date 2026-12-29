"use client";

import type { CSSProperties } from "react";
import { dangerButton } from "./viewKit";
import type { SharedKmlLayer } from "./DemGridView";

type Props = {
  layers: SharedKmlLayer[];
  onToggle: (id: string) => void;
  onZoom: (layer: SharedKmlLayer) => void;
  onRemove: (layer: SharedKmlLayer) => void;
};

const smallLabel: CSSProperties = {
  color: "var(--muted)",
  fontSize: 9,
  letterSpacing: 1.3,
  textTransform: "uppercase",
};
const smallButton: CSSProperties = { fontSize: 12, padding: "4px 8px" };
const hint: CSSProperties = { margin: 0, fontSize: 12, color: "var(--muted)" };
const chip: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 6,
  padding: "4px 8px",
  border: "1px solid var(--border)",
  borderRadius: 8,
  fontSize: 12,
};

/** The shared KML layers in one horizontal row: show on the lower globe, zoom and remove. */
export function KmlLayerList({ layers, onToggle, onZoom, onRemove }: Props) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <span style={smallLabel}>Shared KML layers</span>

      {layers.length === 0 ? (
        <span style={hint}>Attach a KML or KMZ above to list it here.</span>
      ) : (
        layers.map((layer) => (
          <div key={layer.id} style={chip}>
            <label style={{ display: "flex", gap: 6, alignItems: "center", cursor: "pointer" }}>
              <input type="checkbox" checked={layer.visibleTerrain} onChange={() => onToggle(layer.id)} />
              <span style={{ maxWidth: 180, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {layer.name}
              </span>
            </label>

            <button type="button" className="secondary-button" style={smallButton} onClick={() => onZoom(layer)}>
              Zoom
            </button>
            <button
              type="button"
              className="secondary-button"
              style={{ ...smallButton, ...dangerButton }}
              onClick={() => onRemove(layer)}
            >
              Remove
            </button>
          </div>
        ))
      )}
    </div>
  );
}