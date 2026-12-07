"use client";

import { useEffect, useMemo, useState, type KeyboardEvent, type MouseEvent } from "react";
import type { TablePage } from "../../lib/dataExplorer";
import { muted } from "./viewKit";

/**
 * Excel-style table for the Data Explorer.
 * The headings and their column letters come from Python (table.headings). Each cell has an
 * Excel address (for example D15) shown in the name box when it is clicked.
 *
 * Selection is by whole rows:
 *   Click or drag     select a row, or a run of rows
 *   Shift + click     extend the selection from the last row clicked
 *   Ctrl + click      add or remove single rows
 *   Ctrl + A          select every row on the page
 *   Ctrl + C / Copy   copy the selected rows, with the headings, as tab-separated text
 *   Esc               clear the selection
 * Clicking a heading sorts by that column. Selection never changes the stored file.
 */

const SELECT_COLOR = "rgba(57, 185, 178, 0.28)";
const ACTIVE_COLOR = "rgba(57, 185, 178, 0.5)";
const ACCENT = "#39b9b2";

type Active = { row: number; col: number | null };

export function SelectableTable({
  table,
  sort,
  desc,
  onSort,
}: {
  table: TablePage;
  sort: string;
  desc: boolean;
  onSort: (column: string) => void;
}) {
  const [anchor, setAnchor] = useState<number | null>(null);
  const [focus, setFocus] = useState<number | null>(null);
  const [picked, setPicked] = useState<Set<number>>(() => new Set());
  const [dragging, setDragging] = useState(false);
  const [message, setMessage] = useState("");
  const [active, setActive] = useState<Active | null>(null);

  const headings = table.headings ?? [];

  // A different page, sheet or set of columns starts with nothing selected.
  const pageKey = `${table.first_row_number}|${table.columns.join("|")}`;

  useEffect(() => {
    setAnchor(null);
    setFocus(null);
    setPicked(new Set());
    setMessage("");
    setActive(null);
  }, [pageKey]);

  // Releasing the mouse anywhere ends a drag.
  useEffect(() => {
    const stop = () => setDragging(false);
    window.addEventListener("mouseup", stop);
    return () => window.removeEventListener("mouseup", stop);
  }, []);

  const range = useMemo(() => {
    if (anchor === null || focus === null) return null;
    return { top: Math.min(anchor, focus), bottom: Math.max(anchor, focus) };
  }, [anchor, focus]);

  const isSelected = (row: number) => (range !== null && row >= range.top && row <= range.bottom) || picked.has(row);

  const selected: number[] = [];

  for (let row = 0; row < table.rows.length; row++) {
    if (isSelected(row)) selected.push(row);
  }

  /** The Excel-style address of a cell, e.g. D15: column letter from Python, plus the row number. */
  const addressOf = (row: number, col: number) => `${headings[col]?.letter ?? ""}${table.first_row_number + row}`;

  async function copySelection() {
    if (!selected.length) return;

    const header = table.columns.join("\t");
    const body = selected.map((row) => table.rows[row].map((value) => (value === null || value === undefined ? "" : String(value))).join("\t"));

    try {
      await navigator.clipboard.writeText([header, ...body].join("\n"));
      setMessage(`Copied ${selected.length.toLocaleString()} row(s) with their headings. Paste them into Excel or any text editor.`);
    } catch {
      setMessage("The browser blocked clipboard access. Allow clipboard access for this site and try again.");
    }
  }

  function selectAll() {
    if (!table.rows.length) return;

    setPicked(new Set());
    setAnchor(0);
    setFocus(table.rows.length - 1);
  }

  function clearSelection() {
    setAnchor(null);
    setFocus(null);
    setPicked(new Set());
    setMessage("");
    setActive(null);
  }

  function press(event: MouseEvent, row: number, col: number | null = null) {
    if (event.button !== 0) return;

    setActive({ row, col });

    if (event.ctrlKey || event.metaKey) {
      setPicked((previous) => {
        const next = new Set(previous);

        if (range) {
          for (let r = range.top; r <= range.bottom; r++) next.add(r);
        }

        if (next.has(row)) next.delete(row);
        else next.add(row);

        return next;
      });
      setAnchor(null);
      setFocus(null);
      return;
    }

    if (event.shiftKey && anchor !== null) {
      setFocus(row);
      return;
    }

    setPicked(new Set());
    setAnchor(row);
    setFocus(row);
    setDragging(true);
  }

  function enter(row: number) {
    if (dragging) setFocus(row);
  }

  function handleKey(event: KeyboardEvent<HTMLDivElement>) {
    const modifier = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();

    if (modifier && key === "c") {
      event.preventDefault();
      copySelection();
    } else if (modifier && key === "a") {
      event.preventDefault();
      selectAll();
    } else if (event.key === "Escape") {
      clearSelection();
    }
  }

  const activeValue = active && active.col !== null ? table.rows[active.row]?.[active.col] : undefined;
  const count = selected.length;

  return (
    <div style={{ display: "grid", gap: 8, minWidth: 0 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        {active && (
          <div style={nameBox} aria-label="Name box">
            <strong>{active.col !== null ? addressOf(active.row, active.col) : `Row ${table.first_row_number + active.row}`}</strong>
            {active.col !== null && <span style={{ color: "#eef6f8" }}>{activeValue === null || activeValue === undefined ? "" : String(activeValue)}</span>}
          </div>
        )}

        <small style={muted}>
          {count
            ? `${count.toLocaleString()} row(s) selected`
            : "Click a cell to see its address. Click or drag to select rows. Shift+click extends, Ctrl+click adds, Ctrl+A selects all."}
        </small>

        <button className="secondary-button" style={toolButton} type="button" onClick={copySelection} disabled={!count}>
          Copy rows
        </button>

        <button className="secondary-button" style={toolButton} type="button" onClick={clearSelection} disabled={!count && !active}>
          Clear selection
        </button>

        {message && <small style={{ ...muted, color: "#d6a536" }}>{message}</small>}
      </div>

      <div
        tabIndex={0}
        onKeyDown={handleKey}
        style={{ overflow: "auto", maxHeight: "50dvh", border: "1px solid var(--border)", borderRadius: 10, userSelect: "none", outline: "none" }}
      >
        <table style={{ borderCollapse: "collapse", fontSize: 12, minWidth: "100%" }}>
          <thead>
            <tr>
              <th style={cell(true)}>#</th>
              {table.columns.map((column, c) => {
                const heading = headings[c];

                return (
                  <th key={column} style={{ ...cell(true), cursor: "pointer" }} onClick={() => onSort(column)} title={`Sort by ${column}`}>
                    {heading && <div style={{ fontSize: 10, color: "#39b9b2", fontWeight: 600 }}>{heading.letter}</div>}
                    <div>
                      {column}
                      {sort === column ? (desc ? " ▼" : " ▲") : ""}
                    </div>
                    {heading && (
                      <div style={{ fontSize: 10, color: "var(--muted, #8aa)", fontWeight: 400 }}>
                        {heading.type} · {heading.filled.toLocaleString()} filled
                      </div>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, r) => {
              const on = isSelected(r);

              return (
                <tr key={table.first_row_number + r} onMouseEnter={() => enter(r)} style={{ background: on ? SELECT_COLOR : undefined }}>
                  <td
                    onMouseDown={(event) => press(event, r)}
                    style={{
                      ...cell(false),
                      cursor: "pointer",
                      color: on ? "#eef6f8" : "var(--muted, #8aa)",
                      fontWeight: on ? 600 : 400,
                      boxShadow: on ? `inset 3px 0 0 ${ACCENT}` : undefined,
                    }}
                  >
                    {table.first_row_number + r}
                  </td>

                  {row.map((value, c) => {
                    const isActive = active?.row === r && active?.col === c;

                    return (
                      <td
                        key={c}
                        onMouseDown={(event) => press(event, r, c)}
                        style={{
                          ...cell(false),
                          cursor: "cell",
                          background: isActive ? ACTIVE_COLOR : undefined,
                          boxShadow: isActive ? `inset 0 0 0 2px ${ACCENT}` : undefined,
                        }}
                      >
                        {value === null || value === undefined ? "" : String(value)}
                      </td>
                    );
                  })}
                </tr>
              );
            })}

            {table.rows.length === 0 && (
              <tr>
                <td style={cell(false)} colSpan={table.columns.length + 1}>
                  No rows match.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const cell = (head: boolean) => ({
  padding: "6px 10px",
  borderBottom: "1px solid var(--border)",
  textAlign: "left" as const,
  whiteSpace: "nowrap" as const,
  maxWidth: 280,
  overflow: "hidden",
  textOverflow: "ellipsis",
  ...(head ? { position: "sticky" as const, top: 0, background: "#0f1d24", zIndex: 1 } : {}),
});

const nameBox = {
  display: "flex",
  gap: 10,
  alignItems: "center",
  padding: "4px 10px",
  border: "1px solid var(--border)",
  borderRadius: 6,
  fontSize: 12,
  fontFamily: "ui-monospace, Consolas, monospace",
  minWidth: 160,
  color: "#39b9b2",
};

const toolButton = { padding: "5px 12px", fontSize: 12 };
