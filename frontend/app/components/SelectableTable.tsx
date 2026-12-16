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
import type { ExportFormat, TablePage } from "../../lib/dataExplorer";
import { QUICK_OPERATIONS, quickCalculation } from "../../lib/quickCalc";
import { inputStyle, messageOf, muted } from "./viewKit";
import { ContextMenu, type MenuEntry } from "./ContextMenu";
import { RapidAnswerDisplay, type RadLine } from "./RapidAnswerDisplay";

/**
 * Excel-style table for the Data Explorer.
 *
 *   Click a cell           make it the active cell (its address shows in the name box)
 *   Drag across cells      select a rectangle of cells (cursor becomes a diagonal arrow)
 *   Ctrl + click a cell    add or remove that single cell from the selection
 *   Click a column letter  select the whole column (drag across letters for several)
 *   Click a column name    sort by that column
 *   Right-click a heading  sort ascending or descending, rename, or delete the column
 *   Right-click a row no.  delete that row (or every selected row)
 *   Right-click a cell     delete the selected rows, then the cell actions
 *   Eye icon               hide or show the row numbers
 *   Shift + click          extend the selection from the anchor cell
 *   Click a row number     select the whole row (drag to select several rows)
 *   Ctrl + A               select every cell on the page
 *   Ctrl + C               copy the rectangle with its headings (tab-separated)
 *   Esc                    clear the selection
 * Clicking outside closes menus and rename boxes; clicking outside the explorer clears the selection.
 * Selection and deletions never change the stored file.
 */

const ACCENT = "#39b9b2";
const SELECT_COLOR = "rgba(57, 185, 178, 0.22)";
const PICK_COLOR = "rgba(57, 185, 178, 0.34)";
const ACTIVE_COLOR = "rgba(57, 185, 178, 0.45)";
const LETTER_BAND = "#0f1d24";
const NAME_BAND = "#17323d";
const HEAD_TEXT = "#eef6f8";
const HEAD_LINE = "rgba(255, 255, 255, 0.35)";

// Every cell is the same size, as in Excel. Text longer than a cell is cut off with "…".
const COLUMN_WIDTH = 130;
const ROW_NUMBER_WIDTH = 56;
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
type PageWithIds = TablePage & { row_ids?: number[] };
type MenuState =
  | { x: number; y: number; kind: "cell" }
  | { x: number; y: number; kind: "header"; col: number }
  | { x: number; y: number; kind: "row" };

/** The selected block, passed to the explorer when a menu action is chosen. */
export type Selection = { label: string; columns: string[]; values: unknown[][] };

const NO_SELECTION: Bounds = { top: -1, bottom: -2, left: -1, right: -2 };

/** An eye icon. With slashed=true it shows a line through it, meaning "hide". */
function EyeIcon({ slashed }: { slashed: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" />
      <circle cx="12" cy="12" r="3" />
      {slashed && <line x1="2" y1="2" x2="22" y2="22" />}
    </svg>
  );
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? value.toLocaleString() : value.toLocaleString(undefined, { maximumFractionDigits: 6 });
}

type RowProps = {
  r: number;
  rowNumber: number;
  showNumbers: boolean;
  values: Rows[number];
  top: number;
  bottom: number;
  left: number;
  right: number;
  columnCount: number;
  pickedSet: Set<number>;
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
  columnCount,
  pickedSet,
  rowActive,
  activeCol,
  onCellDown,
  onRowDown,
  onEnter,
}: RowProps) {
  const rowOn = r >= top && r <= bottom;

  return (
    <tr>
      {showNumbers && (
        <td
          data-r={r}
          onMouseDown={(event) => onRowDown(event, r)}
          onMouseEnter={() => onEnter(r, values.length - 1)}
          style={{
            ...bodyCell,
            textAlign: "center",
            color: rowOn ? HEAD_TEXT : "var(--muted, #8aa)",
            fontWeight: rowOn ? 600 : 400,
            background: rowOn ? SELECT_COLOR : undefined,
            boxShadow: rowOn ? `inset 3px 0 0 ${ACCENT}` : undefined,
          }}
        >
          {rowNumber}
        </td>
      )}

      {values.map((value, c) => {
        const inRectangle = rowOn && c >= left && c <= right;
        const picked = pickedSet.has(r * columnCount + c);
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
              background: isActive ? ACTIVE_COLOR : picked ? PICK_COLOR : inRectangle ? SELECT_COLOR : undefined,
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

/** The quick arithmetic entries, shown under the actions in the right-click menu. */
const QUICK_MENU: MenuEntry[] = [
  { kind: "divider" },
  { kind: "heading", label: "Quick arithmetic" },
  ...QUICK_OPERATIONS.map((operation) => ({
    kind: "item" as const,
    id: `quick:${operation.key}`,
    label: operation.label,
  })),
];

/** Copy, export and send to chat open as a flyout beside the menu. */
const EXPORT_SUBMENU: MenuEntry = {
  kind: "submenu",
  label: "Copy, export or send to chat",
  children: [
    { id: "export:copy", label: "Copy selection with headings" },
    { id: "export:csv", label: "Export view as CSV" },
    { id: "export:xlsx", label: "Export view as Excel" },
    { id: "export:json", label: "Export view as JSON" },
    { id: "export:chat", label: "Send view to the chat" },
  ],
};

const ACTION_MENU: MenuEntry[] = [
  { kind: "item", id: "stats", label: "Statistics for selection" },
  { kind: "item", id: "calculate", label: "Calculate a column" },
  { kind: "item", id: "convert", label: "Convert units or coordinates" },
  { kind: "item", id: "flag", label: "Flag and check values" },
  EXPORT_SUBMENU,
];

/** The menu for a column heading. */
const HEADER_MENU: MenuEntry[] = [
  { kind: "item", id: "sort-asc", label: "Sort ascending" },
  { kind: "item", id: "sort-desc", label: "Sort descending" },
  { kind: "divider" },
  { kind: "item", id: "rename", label: "Rename column…" },
  { kind: "item", id: "delete", label: "Delete column" },
];

export function SelectableTable({
  table,
  sort,
  desc,
  onSort,
  onSortDirection,
  onRenameColumn,
  onDeleteColumn,
  onDeleteRows,
  onAction,
  onExport,
  onSendToChat,
}: {
  table: TablePage;
  sort: string;
  desc: boolean;
  onSort: (column: string) => void;
  onSortDirection?: (column: string, descending: boolean) => void;
  onRenameColumn?: (column: string, to: string) => Promise<void>;
  onDeleteColumn?: (column: string) => Promise<void>;
  onDeleteRows?: (rows: { id: number; values: unknown[] }[]) => Promise<void>;
  onAction?: (id: string, selection: Selection) => void;
  onExport?: (format: ExportFormat) => void;
  onSendToChat?: () => void;
}) {
  const [anchor, setAnchor] = useState<Cell | null>(null);
  const [focus, setFocus] = useState<Cell | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [active, setActive] = useState<{ row: number; col: number | null } | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [renaming, setRenaming] = useState<{ col: number; value: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [message, setMessage] = useState("");
  const [showNumbers, setShowNumbers] = useState(true);
  const [rad, setRad] = useState<RadLine[]>([]);
  const [radBusy, setRadBusy] = useState(false);

  // The drag mode lives in a ref so mouse-enter handlers keep the same identity during a drag.
  const dragRef = useRef<"cell" | "row" | "column" | null>(null);
  const lineIdRef = useRef(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLDivElement>(null);

  const headings = table.headings ?? [];
  const columnCount = table.columns.length;
  const lastCol = Math.max(0, columnCount - 1);
  const lastRow = Math.max(0, table.rows.length - 1);
  const pageKey = `${table.first_row_number}|${table.columns.join("|")}`;

  // Each cell is numbered by its position: row * columns + column. Ctrl-picked cells use that number.
  const pickedSet = useMemo(() => new Set(picked), [picked]);

  // Table width: the natural width of its columns. Small tables stay small; large tables fill
  // the full width of the panel and scroll sideways if they are wider still.
  const numberColumnWidth = showNumbers ? ROW_NUMBER_WIDTH : 0;
  const tableWidth = numberColumnWidth + columnCount * COLUMN_WIDTH;

  // A different page, sheet or column set starts with nothing selected.
  useEffect(() => {
    setAnchor(null);
    setFocus(null);
    setPicked([]);
    setActive(null);
    setMenu(null);
    setRenaming(null);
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

  // Clicking away:
  //  - anywhere outside the table area closes an open rename box;
  //  - anywhere outside the explorer clears the selection and closes any menu.
  // Clicks inside a menu (role="menu") or the rename box (data-keep-open) are left alone.
  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      if (target.closest('[role="menu"], [data-keep-open]')) return;

      if (!tableRef.current?.contains(target)) {
        setRenaming(null);
      }

      if (!rootRef.current?.contains(target)) {
        setPicked([]);
        setAnchor(null);
        setFocus(null);
        setActive(null);
        setMenu(null);
      }
    };

    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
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
  const rectangleCount = hasSelection ? (sel.bottom - sel.top + 1) * (sel.right - sel.left + 1) : 0;

  /** Every selected cell: the rectangle first, then the Ctrl-picked cells in the order picked. */
  const selectedCells = useMemo<Cell[]>(() => {
    const cells: Cell[] = [];

    if (hasSelection) {
      for (let r = sel.top; r <= sel.bottom; r++) {
        for (let c = sel.left; c <= sel.right; c++) cells.push({ row: r, col: c });
      }
    }

    for (const index of picked) {
      const row = Math.floor(index / columnCount);
      const col = index % columnCount;
      const inRectangle = hasSelection && row >= sel.top && row <= sel.bottom && col >= sel.left && col <= sel.right;
      if (!inRectangle) cells.push({ row, col });
    }

    return cells;
  }, [sel, hasSelection, picked, columnCount]);

  /** The rows the selection touches, in table order. Deleting acts on these whole rows. */
  const selectedRows = useMemo<number[]>(
    () => Array.from(new Set(selectedCells.map((cell) => cell.row))).sort((a, b) => a - b),
    [selectedCells],
  );

  /** Excel-style address of one cell, e.g. D15. */
  const addressOf = (row: number, col: number) => `${headings[col]?.letter ?? ""}${table.first_row_number + row}`;

  /** Excel-style address of the rectangle, e.g. B4:D9. */
  const rangeAddress = () =>
    rectangleCount > 1 ? `${addressOf(sel.top, sel.left)}:${addressOf(sel.bottom, sel.right)}` : addressOf(sel.top, sel.left);

  const isSelected = (row: number, col: number) =>
    (hasSelection && row >= sel.top && row <= sel.bottom && col >= sel.left && col <= sel.right) ||
    pickedSet.has(row * columnCount + col);

  const inSelection = (row: number, col: number | null) => {
    if (col === null) return hasSelection && row >= sel.top && row <= sel.bottom;
    return isSelected(row, col);
  };

  const selectRows = (top: number, bottom: number) => {
    setPicked([]);
    setAnchor({ row: top, col: 0 });
    setFocus({ row: bottom, col: lastCol });
    setActive({ row: top, col: null });
  };

  const selectCell = (row: number, col: number) => {
    setPicked([]);
    setAnchor({ row, col });
    setFocus({ row, col });
    setActive({ row, col });
  };

  const onCellDown = useCallback(
    (event: ReactMouseEvent, row: number, col: number) => {
      if (event.button !== 0) return;
      setActive({ row, col });

      // Ctrl (or Cmd) adds or removes a single cell and does not start a drag.
      if (event.ctrlKey || event.metaKey) {
        const index = row * columnCount + col;
        setPicked((previous) => (previous.includes(index) ? previous.filter((item) => item !== index) : [...previous, index]));
        return;
      }

      if (event.shiftKey && anchor) {
        setFocus({ row, col });
        return;
      }

      setPicked([]);
      setAnchor({ row, col });
      setFocus({ row, col });
      dragRef.current = "cell";
      setDragging(true);
    },
    [anchor, columnCount],
  );

  const onRowDown = useCallback(
    (event: ReactMouseEvent, row: number) => {
      if (event.button !== 0) return;
      setActive({ row, col: null });

      if (event.shiftKey && anchor) {
        setFocus({ row, col: lastCol });
        return;
      }

      setPicked([]);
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

      setPicked([]);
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

  /**
   * Right-click on a heading opens the column menu. On a row number, the row menu.
   * On a cell, the cell menu. Right-clicking inside the current selection keeps it, so the
   * delete option always acts on the rows the user has selected.
   */
  function openMenu(event: ReactMouseEvent<HTMLDivElement>) {
    const th = (event.target as HTMLElement).closest<HTMLElement>("th[data-col]");

    if (th) {
      event.preventDefault();
      setMenu({ x: event.clientX, y: event.clientY, kind: "header", col: Number(th.dataset.col) });
      return;
    }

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

    setMenu(
      col === null
        ? { x: event.clientX, y: event.clientY, kind: "row" }
        : { x: event.clientX, y: event.clientY, kind: "cell" },
    );
  }

  const closeMenu = useCallback(() => setMenu(null), []);

  /** The selection as plain values, for the dialogs. Ctrl-picked cells are listed one per row. */
  function selectionPayload(): Selection {
    if (!picked.length) {
      return {
        label: rangeAddress(),
        columns: table.columns.slice(sel.left, sel.right + 1),
        values: table.rows.slice(sel.top, sel.bottom + 1).map((row) => row.slice(sel.left, sel.right + 1)),
      };
    }

    return {
      label: selectionLabel(),
      columns: Array.from(new Set(selectedCells.map((cell) => table.columns[cell.col]))),
      values: selectedCells.map((cell) => [table.rows[cell.row]?.[cell.col] ?? null]),
    };
  }

  /** A short label for the selection: a range, a few addresses, or a count. */
  function selectionLabel(): string {
    if (!picked.length && hasSelection) return rangeAddress();
    if (selectedCells.length <= 6) return selectedCells.map((cell) => addressOf(cell.row, cell.col)).join(", ");
    return `${selectedCells.length.toLocaleString()} selected cells`;
  }

  function pushLine(line: Omit<RadLine, "id">) {
    lineIdRef.current += 1;
    const id = lineIdRef.current;
    setRad((previous) => [...previous.slice(-19), { ...line, id }]);
  }

  /** Runs one quick arithmetic operation on the selected cells and writes the answer to R.A.D. */
  async function runQuick(operation: string) {
    if (!selectedCells.length) return;

    const label = QUICK_OPERATIONS.find((item) => item.key === operation)?.label ?? operation;
    const expression = `${label} · ${selectionLabel()}`;
    const values = selectedCells.map((cell) => table.rows[cell.row]?.[cell.col] ?? null);

    setRadBusy(true);

    try {
      const answer = await quickCalculation(values, operation);
      const note = `${answer.count.toLocaleString()} number(s) used${
        answer.ignored ? `, ${answer.ignored.toLocaleString()} blank or text ignored` : ""
      }.`;
      pushLine({ expression, result: formatNumber(answer.result), note });
    } catch (failure) {
      pushLine({ expression, result: messageOf(failure, "Could not calculate."), error: true });
    } finally {
      setRadBusy(false);
    }
  }

  /** Deletes every row the selection touches, as one saved step per click. */
  async function deleteSelectedRows() {
    const ids = (table as PageWithIds).row_ids ?? [];

    if (!onDeleteRows || selectedRows.length === 0) return;

    const rows: { id: number; values: unknown[] }[] = [];

    for (const r of selectedRows) {
      const id = ids[r];

      if (id === undefined) {
        setMessage("These rows cannot be deleted from this view. Reload the table and try again.");
        return;
      }

      rows.push({ id, values: table.rows[r] });
    }

    const confirmed =
      rows.length === 1 ||
      window.confirm(
        `Delete ${rows.length.toLocaleString()} rows from this view?\n\nThe original file is unchanged. ` +
          "The deletion is saved as a step under Clean & shape, where you can remove it.",
      );

    if (!confirmed) return;

    try {
      await onDeleteRows(rows);
      setMessage(
        rows.length === 1
          ? `Deleted row ${table.first_row_number + selectedRows[0]} from the view.`
          : `Deleted ${rows.length.toLocaleString()} rows from the view.`,
      );
    } catch (failure) {
      setMessage(messageOf(failure, "Could not delete the rows."));
    }
  }

  /** Copies the selection (with its headings) to the clipboard. */
  async function copyPayload() {
    const payload = selectionPayload();
    const header = payload.columns.join("\t");
    const body = payload.values.map((row) =>
      row.map((value) => (value === null || value === undefined ? "" : String(value))).join("\t"),
    );

    try {
      await navigator.clipboard.writeText([header, ...body].join("\n"));
      setMessage(`Copied ${payload.values.length.toLocaleString()} row(s) with their headings.`);
    } catch {
      setMessage("The browser blocked clipboard access. Allow clipboard access for this site and try again.");
    }
  }

  /** Export and send options from the flyout. They act on the whole view, not the selection. */
  function runExport(kind: string) {
    if (kind === "copy") {
      copyPayload();
      return;
    }

    if (kind === "chat") {
      onSendToChat?.();
      return;
    }

    if (kind === "csv" || kind === "xlsx" || kind === "json") {
      onExport?.(kind);
    }
  }

  /** Sort, rename and delete from the heading menu. */
  async function runHeaderAction(id: string, col: number) {
    const name = table.columns[col];

    if (id === "sort-asc" || id === "sort-desc") {
      onSortDirection?.(name, id === "sort-desc");
      return;
    }

    if (id === "rename") {
      setMessage("");
      setRenaming({ col, value: name });
      return;
    }

    if (id === "delete" && onDeleteColumn) {
      const confirmed = window.confirm(
        `Remove the column "${name}" from this view?\n\nThe original file is unchanged. The removal is saved as a step under Clean & shape, where you can take it out again.`,
      );

      if (!confirmed) return;

      try {
        await onDeleteColumn(name);
        setMessage(`Removed "${name}" from the view.`);
      } catch (failure) {
        setMessage(messageOf(failure, "Could not remove the column."));
      }
    }
  }

  /** Saves the new column name. The backend refuses a name that is already used. */
  async function saveRename() {
    if (!renaming || !onRenameColumn) return;

    const from = table.columns[renaming.col];
    const to = renaming.value.trim();

    if (!to) {
      setMessage("The column name cannot be empty.");
      return;
    }

    if (to === from) {
      setRenaming(null);
      return;
    }

    try {
      await onRenameColumn(from, to);
      setRenaming(null);
      setMessage(`Renamed "${from}" to "${to}". The original file is unchanged.`);
    } catch (failure) {
      setMessage(messageOf(failure, "Could not rename the column."));
    }
  }

  function pickMenuItem(id: string) {
    const current = menu;
    setMenu(null);

    if (current?.kind === "header") {
      runHeaderAction(id, current.col);
      return;
    }

    if (id === "delete-rows") {
      void deleteSelectedRows();
      return;
    }

    if (id.startsWith("quick:")) {
      runQuick(id.slice("quick:".length));
      return;
    }

    if (id.startsWith("export:")) {
      runExport(id.slice("export:".length));
      return;
    }

    if (!hasSelection && !picked.length) return;
    if (!onAction) return;
    onAction(id, selectionPayload());
  }

  // The delete entry names the selection: one row by its sheet number, or a count.
  const deleteEntries: MenuEntry[] =
    onDeleteRows && selectedRows.length > 0
      ? [
          {
            kind: "item",
            id: "delete-rows",
            label:
              selectedRows.length > 1
                ? `Delete ${selectedRows.length.toLocaleString()} selected rows`
                : `Delete row ${table.first_row_number + selectedRows[0]}`,
          },
          { kind: "divider" },
        ]
      : [];

  const rowMenuEntries: MenuEntry[] = deleteEntries.length ? deleteEntries.slice(0, 1) : [];
  const cellMenuEntries: MenuEntry[] = [...deleteEntries, ...ACTION_MENU, ...QUICK_MENU];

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
      setMessage(`Copied ${rectangleCount.toLocaleString()} cell(s) with their headings.`);
    } catch {
      setMessage("The browser blocked clipboard access. Allow clipboard access for this site and try again.");
    }
  }

  function selectAll() {
    if (!table.rows.length) return;
    setPicked([]);
    setAnchor({ row: 0, col: 0 });
    setFocus({ row: table.rows.length - 1, col: lastCol });
  }

  function clearSelection() {
    setAnchor(null);
    setFocus(null);
    setPicked([]);
    setActive(null);
    setMenu(null);
    setRenaming(null);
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
    : hasSelection && rectangleCount > 1
      ? rangeAddress()
      : active.col !== null
        ? addressOf(active.row, active.col)
        : `Row ${table.first_row_number + active.row}`;

  const selectionCount = selectedCells.length;

  return (
    <div ref={rootRef} className="sel-grid" style={{ display: "grid", gap: 8, minWidth: 0 }}>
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
          {selectionCount > 1
            ? `${selectionCount.toLocaleString()} cells selected`
            : "Click or drag to select cells. Ctrl+click adds single cells. Right-click for options."}
        </small>

        <button className="secondary-button" style={toolButton} type="button" onClick={copySelection} disabled={!hasSelection}>
          Copy
        </button>

        <button
          className="secondary-button"
          style={toolButton}
          type="button"
          onClick={clearSelection}
          disabled={!hasSelection && !active && !picked.length}
        >
          Clear selection
        </button>

        {message && <small style={{ ...muted, color: "#d6a536" }}>{message}</small>}
      </div>

      {renaming && (
        <div data-keep-open style={renamePanel}>
          <small style={muted}>Rename "{table.columns[renaming.col]}" to</small>
          <input
            autoFocus
            aria-label="New column name"
            value={renaming.value}
            onChange={(event) => setRenaming({ ...renaming, value: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === "Enter") saveRename();
              if (event.key === "Escape") setRenaming(null);
            }}
            style={{ ...inputStyle, minWidth: 220 }}
          />
          <button className="primary-button" style={toolButton} type="button" onClick={saveRename}>
            Save
          </button>
          <button className="secondary-button" style={toolButton} type="button" onClick={() => setRenaming(null)}>
            Cancel
          </button>
        </div>
      )}

      <RapidAnswerDisplay lines={rad} busy={radBusy} onClear={() => setRad([])} />

      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "center", gap: 4, minWidth: 0 }}>
        {/* Row numbers hidden: an open eye sits outside the table, with no border or header colour. */}
        {!showNumbers && (
          <button
            type="button"
            onClick={() => setShowNumbers(true)}
            title="Show row numbers"
            aria-label="Show row numbers"
            style={eyeOutside}
          >
            <EyeIcon slashed={false} />
          </button>
        )}

        <div
          ref={tableRef}
          tabIndex={0}
          onKeyDown={handleKey}
          onContextMenu={openMenu}
          style={{
            width: "fit-content",
            maxWidth: "100%",
            minWidth: 0,
            overflow: "auto",
            maxHeight: "55dvh",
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
              fontSize: 12,
            }}
          >
            <colgroup>
              {showNumbers && <col style={{ width: numberColumnWidth }} />}
              {table.columns.map((column) => (
                <col key={column} style={{ width: COLUMN_WIDTH }} />
              ))}
            </colgroup>

            <thead>
              {/* Top row: the eye toggle, then the column letters, Excel style. */}
              <tr style={{ height: LETTER_ROW_HEIGHT }}>
                {showNumbers && (
                  <th style={{ ...headLetter, padding: 0, textAlign: "center" }}>
                    <button
                      type="button"
                      onClick={() => setShowNumbers(false)}
                      title="Hide row numbers"
                      aria-label="Hide row numbers"
                      style={cornerToggle}
                    >
                      <EyeIcon slashed />
                    </button>
                  </th>
                )}
                {table.columns.map((column, c) => (
                  <th
                    key={`letter-${c}`}
                    data-col={c}
                    title={`Select column ${headings[c]?.letter ?? ""}`}
                    onMouseDown={(event) => onColumnDown(event, c)}
                    onMouseEnter={() => onEnter(lastRow, c)}
                    style={{ ...headLetter, cursor: "cell", textAlign: "center" }}
                  >
                    {headings[c]?.letter ?? ""}
                  </th>
                ))}
              </tr>

              {/* Second row: column names, slightly lighter. Click a name to sort, right-click for options. */}
              <tr>
                {showNumbers && <th style={{ ...headName, top: LETTER_ROW_HEIGHT }} />}
                {table.columns.map((column, c) => (
                  <th
                    key={column}
                    data-col={c}
                    onClick={() => onSort(column)}
                    title={`Sort by ${column}. Right-click for more options.`}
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
                  columnCount={columnCount}
                  pickedSet={pickedSet}
                  rowActive={active?.row === r}
                  activeCol={active?.col ?? null}
                  onCellDown={onCellDown}
                  onRowDown={onRowDown}
                  onEnter={onEnter}
                />
              ))}

              {table.rows.length === 0 && (
                <tr>
                  <td style={{ ...bodyCell, height: ROW_HEIGHT }} colSpan={columnCount + (showNumbers ? 1 : 0)}>
                    No rows match.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          entries={
            menu.kind === "header" ? HEADER_MENU : menu.kind === "row" ? rowMenuEntries : cellMenuEntries
          }
          onPick={pickMenuItem}
          onClose={closeMenu}
        />
      )}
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

/** The eye toggle in the dark corner cell, next to the column letters. */
const cornerToggle: CSSProperties = {
  width: "100%",
  height: "100%",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  background: "none",
  border: "none",
  color: ACCENT,
  cursor: "pointer",
  padding: 0,
};

/** The open eye shown outside the table when row numbers are hidden. No border, no header colour. */
const eyeOutside: CSSProperties = {
  background: "none",
  border: "none",
  color: "var(--fg, inherit)",
  cursor: "pointer",
  padding: "2px 4px",
  marginTop: 4,
  opacity: 0.85,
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

const renamePanel: CSSProperties = {
  display: "flex",
  gap: 8,
  alignItems: "center",
  flexWrap: "wrap",
  padding: "8px 10px",
  border: "1px solid var(--border)",
  borderRadius: 8,
};

const toolButton = { padding: "5px 12px", fontSize: 12 };