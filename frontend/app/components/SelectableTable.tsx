"use client";

import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import type { TablePage } from "../../lib/dataExplorer";
import { muted } from "./viewKit";
import { ContextMenu } from "./ContextMenu";

/**
 * Excel-style table for the Data Explorer.
 *
 *   Click a cell          make it the active cell (its address shows in the name box)
 *   Drag across cells     select a rectangle of cells (cursor becomes a diagonal arrow)
 *   Click a column letter select the whole column (drag across letters for several columns)
 *   Click a column name   sort by that column
 *   Hide / Reveal         in the corner cell: hide or show the row numbers
 *   Shift + click         extend the selection from the anchor cell
 *   Click a row number    select the whole row (drag to select several rows)
 *   Right-click           open the app menu for the selection
 *   Ctrl + A              select every cell on the page
 *   Ctrl + C              copy the selection with its headings (tab-separated)
 *   Esc                   clear the selection
 * Selection never changes the stored file.
 */

const ACCENT = "#39b9b2";
const SELECT_COLOR = "rgba(57, 185, 178, 0.22)";
const ACTIVE_COLOR = "rgba(57, 185, 178, 0.45)";
const LETTER_BAND = "#0f1d24";
const NAME_BAND = "#17323d";
const HEAD_TEXT = "#eef6f8";
const HEAD_LINE = "rgba(255, 255, 255, 0.35)";

// Every cell is the same size, as in Excel. Text longer than a cell is cut off with "…".
const COLUMN_WIDTH = 130;
const ROW_NUMBER_WIDTH = 56;
const ROW_NUMBER_HIDDEN_WIDTH = 64;
const ROW_HEIGHT = 26;
const LETTER_ROW_HEIGHT = 24;

const gridCss = `
  .sel-grid { --grid-line: rgba(255, 255, 255, 0.12); }
  @media (prefers-color-scheme: light) {
    .sel-grid { --grid-line: rgba(0, 0, 0, 0.14); }
  }
  :root[data-theme="light"] .sel-grid { --grid-line: rgba(0, 0, 0, 0.14); }
  :root[data-theme="dark"] .sel-grid { --grid-line: rgba(255, 255, 255, 0.12); }
`;

type Cell = { row: number; col: number };
type Bounds = { top: number; bottom: number; left: number; right: number };
type Rows = TablePage["rows"];

/** The selected block, passed to the explorer when a menu action is chosen. */
export type Selection = { label: string; columns: string[]; values: unknown[][] };

const NO_SELECTION: Bounds = { top: -1, bottom: -2, left: -1, right: -2 };

type RowProps = {
  r: number;
  rowNumber: number;
  showNumbers: boolean;
  values: Rows[number];
  top: number;
  bottom: number;
  left: number;
  right: number;
  rowActive: boolean;
  activeCol: number | null;
  onCellDown: (event: ReactMouseEvent, row: number, col: number) => void;
  onRowDown: (event: ReactMouseEvent, row: number) => void;
  onEnter: (row: number, col: number) => void;
};

/** One table row. Memoised so a drag only re-renders rows whose selection state changed. */
const BodyRow = memo(function BodyRow({
  r,
  rowNumber,
  showNumbers,
  values,
  top,
  bottom,
  left,
  right,
  rowActive,
  activeCol,
  onCellDown,
  onRowDown,
  onEnter,
}: RowProps) {
  const rowOn = r >= top && r <= bottom;

  return (
    <tr>
      <td
        data-r={r}
        onMouseDown={(event) => onRowDown(event, r)}
        onMouseEnter={() => onEnter(r, values.length - 1)}
        style={{
          ...bodyCell,
          ...(showNumbers ? { textAlign: "center" as const } : { padding: 0 }),
          color: rowOn ? HEAD_TEXT : "var(--muted, #8aa)",
          fontWeight: rowOn ? 600 : 400,
          background: rowOn ? SELECT_COLOR : undefined,
          boxShadow: rowOn ? `inset 3px 0 0 ${ACCENT}` : undefined,
        }}
      >
        {showNumbers ? rowNumber : ""}
      </td>

      {values.map((value, c) => {
        const on = rowOn && c >= left && c <= right;
        const isActive = rowActive && activeCol === c;

        return (
          <td
            key={c}
            data-r={r}
            data-c={c}
            onMouseDown={(event) => onCellDown(event, r, c)}
            onMouseEnter={() => onEnter(r, c)}
            style={{
              ...bodyCell,
              background: isActive ? ACTIVE_COLOR : on ? SELECT_COLOR : undefined,
              boxShadow: isActive ? `inset 0 0 0 2px ${ACCENT}` : undefined,
            }}
          >
            {value === null || value === undefined ? "" : String(value)}
          </td>
        );
      })}
    </tr>
  );
});

export function SelectableTable({
  table,
  sort,
  desc,
  onSort,
  onAction,
}: {
  table: TablePage;
  sort: string;
  desc: boolean;
  onSort: (column: string) => void;
  onAction?: (id: string, selection: Selection) => void;
}) {
  const [anchor, setAnchor] = useState<Cell | null>(null);
  const [focus, setFocus] = useState<Cell | null>(null);
  const [active, setActive] = useState<{ row: number; col: number | null } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [message, setMessage] = useState("");
  const [showNumbers, setShowNumbers] = useState(true);

  // The drag mode lives in a ref so mouse-enter handlers keep the same identity during a drag.
  const dragRef = useRef<"cell" | "row" | "column" | null>(null);

  const headings = table.headings ?? [];
  const lastCol = Math.max(0, table.columns.length - 1);
  const lastRow = Math.max(0, table.rows.length - 1);
  const pageKey = `${table.first_row_number}|${table.columns.join("|")}`;

  const rowNumberWidth = showNumbers ? ROW_NUMBER_WIDTH : ROW_NUMBER_HIDDEN_WIDTH;

  // Table width: the natural width of its columns. Small tables stay small; large tables fill
  // the full width of the panel (minWidth 100%) and scroll sideways if they are wider still.
  const tableWidth = rowNumberWidth + table.columns.length * COLUMN_WIDTH;

  // A different page, sheet or column set starts with nothing selected.
  useEffect(() => {
    setAnchor(null);
    setFocus(null);
    setActive(null);
    setMenu(null);
    setMessage("");
  }, [pageKey]);

  // Releasing the mouse anywhere ends a drag.
  useEffect(() => {
    const stop = () => {
      dragRef.current = null;
      setDragging(false);
    };
    window.addEventListener("mouseup", stop);
    return () => window.removeEventListener("mouseup", stop);
  }, []);

  const sel: Bounds = useMemo(() => {
    if (!anchor || !focus) return NO_SELECTION;

    return {
      top: Math.min(anchor.row, focus.row),
      bottom: Math.max(anchor.row, focus.row),
      left: Math.min(anchor.col, focus.col),
      right: Math.max(anchor.col, focus.col),
    };
  }, [anchor, focus]);

  const hasSelection = sel.top >= 0;
  const cellCount = hasSelection ? (sel.bottom - sel.top + 1) * (sel.right - sel.left + 1) : 0;

  /** Excel-style address of one cell, e.g. D15. */
  const addressOf = (row: number, col: number) => `${headings[col]?.letter ?? ""}${table.first_row_number + row}`;

  /** Excel-style address of the selection, e.g. B4:D9. */
  const rangeAddress = () =>
    cellCount > 1 ? `${addressOf(sel.top, sel.left)}:${addressOf(sel.bottom, sel.right)}` : addressOf(sel.top, sel.left);

  const inSelection = (row: number, col: number | null) => {
    if (!hasSelection) return false;
    if (row < sel.top || row > sel.bottom) return false;
    return col === null || (col >= sel.left && col <= sel.right);
  };

  const selectRows = (top: number, bottom: number) => {
    setAnchor({ row: top, col: 0 });
    setFocus({ row: bottom, col: lastCol });
    setActive({ row: top, col: null });
  };

  const selectCell = (row: number, col: number) => {
    setAnchor({ row, col });
    setFocus({ row, col });
    setActive({ row, col });
  };

  const onCellDown = useCallback(
    (event: ReactMouseEvent, row: number, col: number) => {
      if (event.button !== 0) return;
      setActive({ row, col });

      if (event.shiftKey && anchor) {
        setFocus({ row, col });
        return;
      }

      setAnchor({ row, col });
      setFocus({ row, col });
      dragRef.current = "cell";
      setDragging(true);
    },
    [anchor],
  );

  const onRowDown = useCallback(
    (event: ReactMouseEvent, row: number) => {
      if (event.button !== 0) return;
      setActive({ row, col: null });

      if (event.shiftKey && anchor) {
        setFocus({ row, col: lastCol });
        return;
      }

      setAnchor({ row, col: 0 });
      setFocus({ row, col: lastCol });
      dragRef.current = "row";
      setDragging(true);
    },
    [anchor, lastCol],
  );

  /** Pressing a column letter selects the whole column, Excel style. */
  const onColumnDown = useCallback(
    (event: ReactMouseEvent, col: number) => {
      if (event.button !== 0) return;

      if (event.shiftKey && anchor) {
        setFocus({ row: lastRow, col });
        return;
      }

      setActive({ row: 0, col });
      setAnchor({ row: 0, col });
      setFocus({ row: lastRow, col });
      dragRef.current = "column";
      setDragging(true);
    },
    [anchor, lastRow],
  );

  const onEnter = useCallback(
    (row: number, col: number) => {
      const mode = dragRef.current;
      if (!mode) return;

      if (mode === "column") {
        setFocus({ row: lastRow, col });
        return;
      }

      setFocus({ row, col: mode === "row" ? lastCol : col });
    },
    [lastCol, lastRow],
  );

  function openMenu(event: ReactMouseEvent<HTMLDivElement>) {
    const td = (event.target as HTMLElement).closest<HTMLElement>("td[data-r]");
    if (!td) return;

    event.preventDefault();

    const row = Number(td.dataset.r);
    const col = td.dataset.c === undefined ? null : Number(td.dataset.c);

    // Right-clicking outside the selection selects what was clicked first, as Excel does.
    if (!inSelection(row, col)) {
      if (col === null) selectRows(row, row);
      else selectCell(row, col);
    }

    setMenu({ x: event.clientX, y: event.clientY });
  }

  const closeMenu = useCallback(() => setMenu(null), []);

  /** The selected block as plain values, for the dialog to use. */
  function selectionPayload(): Selection {
    return {
      label: rangeAddress(),
      columns: table.columns.slice(sel.left, sel.right + 1),
      values: table.rows.slice(sel.top, sel.bottom + 1).map((row) => row.slice(sel.left, sel.right + 1)),
    };
  }

  function pickMenuItem(id: string) {
    setMenu(null);
    if (!hasSelection || !onAction) return;
    onAction(id, selectionPayload());
  }

  async function copySelection() {
    if (!hasSelection) return;

    const header = table.columns.slice(sel.left, sel.right + 1).join("\t");
    const body: string[] = [];

    for (let r = sel.top; r <= sel.bottom; r++) {
      body.push(
        table.rows[r]
          .slice(sel.left, sel.right + 1)
          .map((value) => (value === null || value === undefined ? "" : String(value)))
          .join("\t"),
      );
    }

    try {
      await navigator.clipboard.writeText([header, ...body].join("\n"));
      setMessage(`Copied ${cellCount.toLocaleString()} cell(s) with their headings.`);
    } catch {
      setMessage("The browser blocked clipboard access. Allow clipboard access for this site and try again.");
    }
  }

  function selectAll() {
    if (!table.rows.length) return;
    setAnchor({ row: 0, col: 0 });
    setFocus({ row: table.rows.length - 1, col: lastCol });
  }

  function clearSelection() {
    setAnchor(null);
    setFocus(null);
    setActive(null);
    setMenu(null);
    setMessage("");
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

  const nameBoxText = !active
    ? ""
    : hasSelection && cellCount > 1
      ? rangeAddress()
      : active.col !== null
        ? addressOf(active.row, active.col)
        : `Row ${table.first_row_number + active.row}`;

  return (
    <div className="sel-grid" style={{ display: "grid", gap: 8, minWidth: 0 }}>
      <style>{gridCss}</style>

      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        {active && (
          <div style={nameBox} aria-label="Name box">
            <strong>{nameBoxText}</strong>
            {active.col !== null && (
              <span style={{ color: HEAD_TEXT }}>
                {activeValue === null || activeValue === undefined ? "" : String(activeValue)}
              </span>
            )}
          </div>
        )}

        <small style={muted}>
          {hasSelection && cellCount > 1
            ? `${cellCount.toLocaleString()} cells selected`
            : "Click or drag to select cells. Click a letter to select a column. Right-click for options."}
        </small>

        <button className="secondary-button" style={toolButton} type="button" onClick={copySelection} disabled={!hasSelection}>
          Copy
        </button>

        <button className="secondary-button" style={toolButton} type="button" onClick={clearSelection} disabled={!hasSelection && !active}>
          Clear selection
        </button>

        {message && <small style={{ ...muted, color: "#d6a536" }}>{message}</small>}
      </div>

      <div
        tabIndex={0}
        onKeyDown={handleKey}
        onContextMenu={openMenu}
        style={{
          overflow: "auto",
          maxHeight: "55dvh",
          width: "100%",
          border: "1px solid var(--border)",
          borderRadius: 10,
          userSelect: "none",
          outline: "none",
          cursor: dragging ? "nwse-resize" : "cell",
        }}
      >
        <table
          style={{
            borderCollapse: "collapse",
            tableLayout: "fixed",
            width: tableWidth,
            minWidth: "100%",
            fontSize: 12,
          }}
        >
          <colgroup>
            <col style={{ width: rowNumberWidth }} />
            {table.columns.map((column) => (
              <col key={column} style={{ width: COLUMN_WIDTH }} />
            ))}
          </colgroup>

          <thead>
            {/* Top row: the corner toggle, then the column letters, Excel style. */}
            <tr style={{ height: LETTER_ROW_HEIGHT }}>
              <th style={{ ...headLetter, padding: 0, textAlign: "center" }}>
                <button
                  type="button"
                  onClick={() => setShowNumbers((shown) => !shown)}
                  title={showNumbers ? "Hide row numbers" : "Show row numbers"}
                  aria-label={showNumbers ? "Hide row numbers" : "Show row numbers"}
                  style={cornerToggle}
                >
                  {showNumbers ? "Hide" : "Reveal"}
                </button>
              </th>
              {table.columns.map((column, c) => (
                <th
                  key={`letter-${c}`}
                  title={`Select column ${headings[c]?.letter ?? ""}`}
                  onMouseDown={(event) => onColumnDown(event, c)}
                  onMouseEnter={() => onEnter(lastRow, c)}
                  style={{ ...headLetter, cursor: "cell", textAlign: "center" }}
                >
                  {headings[c]?.letter ?? ""}
                </th>
              ))}
            </tr>

            {/* Second row: column names, slightly lighter. Click a name to sort. */}
            <tr>
              <th style={{ ...headName, top: LETTER_ROW_HEIGHT, textAlign: "center" }}>{showNumbers ? "#" : ""}</th>
              {table.columns.map((column) => (
                <th
                  key={column}
                  onClick={() => onSort(column)}
                  title={`Sort by ${column}`}
                  style={{ ...headName, top: LETTER_ROW_HEIGHT, cursor: "pointer" }}
                >
                  <div style={ellipsis}>
                    {column}
                    {sort === column ? (desc ? " ▼" : " ▲") : ""}
                  </div>
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            {table.rows.map((row, r) => (
              <BodyRow
                key={table.first_row_number + r}
                r={r}
                rowNumber={table.first_row_number + r}
                showNumbers={showNumbers}
                values={row}
                top={sel.top}
                bottom={sel.bottom}
                left={sel.left}
                right={sel.right}
                rowActive={active?.row === r}
                activeCol={active?.col ?? null}
                onCellDown={onCellDown}
                onRowDown={onRowDown}
                onEnter={onEnter}
              />
            ))}

            {table.rows.length === 0 && (
              <tr>
                <td style={{ ...bodyCell, height: ROW_HEIGHT }} colSpan={table.columns.length + 1}>
                  No rows match.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {menu && <ContextMenu x={menu.x} y={menu.y} onPick={pickMenuItem} onClose={closeMenu} />}
    </div>
  );
}

/** A body cell: fixed height and width, grid lines on the right and bottom, like Excel. */
const bodyCell: CSSProperties = {
  height: ROW_HEIGHT,
  padding: "0 8px",
  textAlign: "left",
  verticalAlign: "middle",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
  borderRight: "1px solid var(--grid-line)",
  borderBottom: "1px solid var(--grid-line)",
};

/** Top header row: the column letters, on the darkest band, with lines that contrast with it. */
const headLetter: CSSProperties = {
  position: "sticky",
  top: 0,
  zIndex: 2,
  height: LETTER_ROW_HEIGHT,
  padding: "0 8px",
  background: LETTER_BAND,
  color: ACCENT,
  fontWeight: 700,
  fontSize: 11,
  whiteSpace: "nowrap",
  borderRight: `1px solid ${HEAD_LINE}`,
  borderBottom: `1px solid ${HEAD_LINE}`,
};

/** Second header row: the column names, on a slightly lighter band, with lines that contrast with it. */
const headName: CSSProperties = {
  position: "sticky",
  zIndex: 1,
  height: 44,
  padding: "4px 8px",
  background: NAME_BAND,
  color: HEAD_TEXT,
  fontWeight: 600,
  textAlign: "left",
  verticalAlign: "middle",
  overflow: "hidden",
  borderRight: `1px solid ${HEAD_LINE}`,
  borderBottom: `1px solid ${HEAD_LINE}`,
};

/** The Hide / Reveal toggle in the corner cell, next to the column letters. */
const cornerToggle: CSSProperties = {
  width: "100%",
  height: "100%",
  background: "none",
  border: "none",
  color: ACCENT,
  fontWeight: 700,
  fontSize: 10,
  cursor: "pointer",
  padding: 0,
};

const ellipsis: CSSProperties = {
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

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
  color: ACCENT,
};

const toolButton = { padding: "5px 12px", fontSize: 12 };