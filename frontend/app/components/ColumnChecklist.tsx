"use client";

import { useState } from "react";

const TEXT = "#eef6f8";
const SURFACE = "#0f1d24";
const ACCENT = "#39b9b2";

/** A dark-theme dropdown with checkboxes, for choosing several columns. */
export function ColumnChecklist({
  columns,
  selected,
  onChange,
}: {
  columns: string[];
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  const [open, setOpen] = useState(false);

  const toggle = (column: string) =>
    onChange(selected.includes(column) ? selected.filter((item) => item !== column) : [...selected, column]);

  return (
    <div style={{ position: "relative" }}>
      <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} style={trigger}>
        {selected.length ? `${selected.length} column${selected.length > 1 ? "s" : ""} selected` : "Choose columns…"} ▾
      </button>

      {open && (
        <div role="listbox" aria-multiselectable="true" style={panel}>
          <div style={{ display: "flex", justifyContent: "space-between", paddingBottom: 6, borderBottom: "1px solid var(--border)" }}>
            <button type="button" onClick={() => onChange(columns)} style={link}>
              Select all
            </button>
            <button type="button" onClick={() => onChange([])} style={link}>
              Clear
            </button>
          </div>

          {columns.map((column) => (
            <label key={column} style={row}>
              <input type="checkbox" checked={selected.includes(column)} onChange={() => toggle(column)} style={{ accentColor: ACCENT }} />
              {column}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

const trigger = {
  background: SURFACE,
  color: TEXT,
  border: "1px solid var(--border)",
  borderRadius: 8,
  padding: "6px 10px",
  fontSize: 12,
  minWidth: 200,
  textAlign: "left" as const,
  cursor: "pointer",
};

const panel = {
  position: "absolute" as const,
  top: "100%",
  left: 0,
  zIndex: 20,
  marginTop: 4,
  minWidth: 260,
  maxHeight: 280,
  overflowY: "auto" as const,
  display: "grid",
  gap: 2,
  padding: 8,
  background: SURFACE,
  color: TEXT,
  border: "1px solid var(--border)",
  borderRadius: 8,
  boxShadow: "0 8px 24px rgba(0,0,0,0.4)",
};

const row = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  padding: "4px 6px",
  fontSize: 12,
  color: TEXT,
  cursor: "pointer",
};

const link = {
  background: "none",
  border: "none",
  color: ACCENT,
  fontSize: 12,
  cursor: "pointer",
  padding: 4,
};
