"use client";

import { useEffect, useState } from "react";
import { listFiles } from "../../lib/db";
import {
  OPERATORS,
  addElevation,
  addTransform,
  clearTransforms,
  downloadTable,
  buildChatAttachment,
  getCoordinateCandidates,
  getDistances,
  getProfile,
  getSheets,
  getTable,
  getTransforms,
  isTableFile,
  setTransforms,
  type CoordinateCandidates,
  type DistanceTables as DistanceResult,
  type ExportFormat,
  type Filter,
  type SheetInfoState,
  type SheetProfile,
  type TablePage,
  type TableQuery,
  type TransformStep,
} from "../../lib/dataExplorer";
import { inputStyle, messageOf, muted, useLoad } from "./viewKit";
import { ColumnChecklist } from "./ColumnChecklist";
import { SelectableTable, type Selection } from "./SelectableTable";
import { OperationsDialog, type ActionId } from "./OperationsDialog";
import { FormulasRibbon } from "./FormulasRibbon";
import { ScrollbarTheme } from "./ThemedScrollbar";
import { renameColumn, removeColumn } from "../../lib/columnActions";
import { deleteRows } from "../../lib/rowActions";
import { describeOperation, type OperationStep } from "../../lib/operations";
import { DistanceTables } from "./DistanceTables";
import { saveExplorerAttachment } from "../../lib/explorerHandoff";
import { setActiveDataset } from "../../lib/datasetStore";

/**
 * Data Explorer: browse, clean, shape and derive from the real rows of a CSV or Excel file.
 * Everything here is calculated by Python, never by the AI. Cleaning steps, calculated
 * columns and the current view (search, sort, filters, page) are saved per file and sheet,
 * so the work is exactly as left even after signing out and back in.
 *
 * The explorer can be opened from the AI chat ("chat" mode, which loads the data into the chat)
 * or from the Analytics side panel ("analytics" mode, which loads the file and sheet into analytics).
 */

const PAGE_SIZES = [25, 50, 100, 250];
const FILL_METHODS: { value: "mean" | "median" | "mode" | "zero" | "value"; label: string; needsValue: boolean }[] = [
  { value: "mean", label: "the column's mean", needsValue: false },
  { value: "median", label: "the column's median", needsValue: false },
  { value: "mode", label: "the column's most common value", needsValue: false },
  { value: "zero", label: "zero", needsValue: false },
  { value: "value", label: "a value I give", needsValue: true },
];
const CAST_TYPES = [
  { value: "number", label: "Number" },
  { value: "text", label: "Text" },
  { value: "date", label: "Date" },
];
const CLEAN_OPS = [
  { value: "drop_column", label: "Remove columns" },
  { value: "rename_column", label: "Rename a column" },
  { value: "cast_type", label: "Change a column's type" },
  { value: "fill_missing", label: "Fill missing values" },
  { value: "drop_duplicates", label: "Remove duplicate rows" },
  { value: "drop_empty_rows", label: "Remove empty rows" },
  { value: "drop_empty_columns", label: "Remove empty columns" },
  { value: "drop_rows_with_only", label: "Remove rows with only these columns filled" },
];
const EXPORT_FORMATS: { value: ExportFormat; label: string }[] = [
  { value: "csv", label: "CSV" },
  { value: "xlsx", label: "Excel (.xlsx)" },
  { value: "json", label: "JSON" },
];

type Tool = "none" | "clean" | "elevation" | "coordinates";

/** Where the explorer was opened from, which decides what its load button does. */
export type ExplorerMode = "chat" | "analytics";

export type AnalyticsTarget = { fileId: string; fileName: string; sheet: string };

function describeStep(step: TransformStep): string {
  switch (step.op) {
    case "drop_column": {
      const names = step.columns ?? [step.column ?? ""];
      return `Remove ${names.length > 1 ? "columns" : "column"} ${names.map((name) => `"${name}"`).join(", ")}`;
    }
    case "rename_column":
      return `Rename "${step.column}" to "${step.to}"`;
    case "drop_duplicates":
      return "Remove duplicate rows";
    case "drop_empty_rows":
      return "Remove empty rows";
    case "drop_empty_columns":
      return "Remove empty columns";
    case "drop_rows_with_only":
      return step.mode === "incomplete"
        ? `Keep only rows complete in ${step.columns.map((name) => `"${name}"`).join(", ")}`
        : `Remove rows that hold only ${step.columns.map((name) => `"${name}"`).join(", ")}`;
    case "fill_missing":
      return `Fill missing values in "${step.column}" with ${FILL_METHODS.find((item) => item.value === step.method)?.label ?? step.method}`;
    case "cast_type":
      return `Change "${step.column}" to ${CAST_TYPES.find((item) => item.value === step.type)?.label ?? step.type}`;
    case "calculate_elevation":
      return `Calculate "${step.new_column ?? "Elevation"}" = ${step.collar_column} − ${step.water_column}`;
    default: {
      const extra = step as unknown as { op: string; rows?: unknown[] };
      if (extra.op === "drop_rows") return `Delete ${(extra.rows ?? []).length.toLocaleString()} row(s) from the view`;
      return describeOperation(step as OperationStep);
    }
  }
}

export function DataExplorer({
  startFileId,
  startSheet,
  onBack,
  mode = "chat",
  onLoadIntoAnalytics,
}: {
  startFileId: string | null;
  startSheet?: string;
  onBack: () => void;
  mode?: ExplorerMode;
  /** Analytics mode only: receives the file and sheet the user chose to load into analytics. */
  onLoadIntoAnalytics?: (target: AnalyticsTarget) => void;
}) {
  // Every stored CSV and Excel file, so the explorer is available at any time.
  const stored = useLoad(listFiles, true, 0);
  const files = (stored.data ?? []).filter((item) => isTableFile(item.name));
  const [fileId, setFileId] = useState(startFileId ?? "");

  useEffect(() => {
    if (!fileId && files.length) setFileId(files[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stored.data]);

  const [sheets, setSheetsList] = useState<SheetInfoState[]>([]);
  const [query, setQuery] = useState<TableQuery>({ sheet: "", page: 1, pageSize: 50, search: "", sort: "", desc: false, filters: [] });
  const [searchText, setSearchText] = useState("");
  const [table, setTable] = useState<TablePage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [draft, setDraft] = useState<Filter>({ column: "", op: "=", value: "" });
  const [summary, setSummary] = useState<SheetProfile[] | null>(null);
  const [showSummary, setShowSummary] = useState(false);
  const [exportFormat, setExportFormat] = useState<ExportFormat>("csv");
  const [action, setAction] = useState<{ id: ActionId; selection: Selection } | null>(null);

  const [tool, setTool] = useState<Tool>("none");
  const [transforms, setTransformsList] = useState<TransformStep[]>([]);
  const [cleanOp, setCleanOp] = useState("drop_column");
  const [cleanColumn, setCleanColumn] = useState("");
  const [cleanColumns, setCleanColumns] = useState<string[]>([]);
  const [cleanMode, setCleanMode] = useState<"only_these" | "incomplete">("only_these");
  const [cleanTo, setCleanTo] = useState("");
  const [cleanFillMethod, setCleanFillMethod] = useState<"mean" | "median" | "mode" | "zero" | "value">("mean");
  const [cleanValue, setCleanValue] = useState("");
  const [cleanType, setCleanType] = useState("number");
  const [cleanBusy, setCleanBusy] = useState(false);

  // Calculate elevation: collar column minus water column, for every row.
  const [collarColumn, setCollarColumn] = useState("");
  const [waterColumn, setWaterColumn] = useState("");
  const [elevationColumn, setElevationColumn] = useState("Elevation");
  const [elevationBusy, setElevationBusy] = useState(false);

  // Compare locations: one distance table per borehole.
  const [coordinates, setCoordinates] = useState<CoordinateCandidates | null>(null);
  const [coordIdColumn, setCoordIdColumn] = useState("");
  const [xColumn, setXColumn] = useState("");
  const [yColumn, setYColumn] = useState("");
  const [coordKind, setCoordKind] = useState<"latlon" | "projected">("latlon");
  const [distances, setDistances] = useState<DistanceResult | null>(null);
  const [coordBusy, setCoordBusy] = useState(false);
  const [sending, setSending] = useState(false);

  const file = files.find((item) => item.id === fileId);

  // After a calculation, conversion, flag, rename or delete: reload the rows and the saved steps.
  function afterOperation() {
    reload();
    getTransforms(fileId, query.sheet)
      .then((result) => setTransformsList(result.transforms))
      .catch(() => undefined);
  }

  // A different file: load its sheets (with what is already cleaned, and the saved view).
  useEffect(() => {
    if (!fileId) return;

    let current = true;

    setError("");
    setNotice("");
    setTable(null);
    setSearchText("");
    setSummary(null);
    setShowSummary(false);
    setTool("none");
    setLoading(true);

    getSheets(fileId)
      .then((result) => {
        if (!current) return;
        setSheetsList(result.sheets);
        const first = result.sheets.find((sheet) => sheet.name === startSheet) ?? result.sheets[0];
        const view = (first?.view ?? {}) as Partial<TableQuery>;
        setSearchText(view.search ?? "");
        setQuery({
          sheet: first?.name ?? "",
          page: view.page ?? 1,
          pageSize: view.pageSize ?? 50,
          search: view.search ?? "",
          sort: view.sort ?? "",
          desc: view.desc ?? false,
          filters: view.filters ?? [],
        });
      })
      .catch((failure) => {
        if (!current) return;
        setError(messageOf(failure, "Could not open the file."));
        setLoading(false);
      });

    return () => {
      current = false;
    };
  }, [fileId]);

  // Any change to the sheet, page, search, sort or filters loads that page (and saves the view).
  useEffect(() => {
    if (!fileId || !query.sheet) return;

    let current = true;

    setLoading(true);
    setError("");

    getTable(fileId, query)
      .then((result) => {
        if (!current) return;
        setTable(result);
        if (result.skipped_steps.length) {
          setNotice(
            `${result.skipped_steps.length} saved cleaning step(s) no longer apply and were skipped: ${result.skipped_steps
              .map((item) => item.reason)
              .join("; ")}`,
          );
        } else {
          setNotice("");
        }
      })
      .catch((failure) => current && setError(messageOf(failure, "Could not load the table.")))
      .finally(() => current && setLoading(false));

    return () => {
      current = false;
    };
  }, [fileId, query]);

  // Switching tools loads what that tool needs.
  useEffect(() => {
    if (!fileId || !query.sheet) return;

    if (tool === "clean") {
      getTransforms(fileId, query.sheet)
        .then((result) => setTransformsList(result.transforms))
        .catch((failure) => setError(messageOf(failure, "Could not load the cleaning steps.")));
    }

    if (tool === "coordinates" && !coordinates) {
      getCoordinateCandidates(fileId, query.sheet)
        .then((result) => {
          setCoordinates(result);
          setCoordIdColumn(result.id_candidates[0] ?? "");
          const latlon = result.lat_candidates.length > 0 && result.lon_candidates.length > 0;
          setCoordKind(latlon ? "latlon" : "projected");
          setXColumn((latlon ? result.lon_candidates[0] : result.easting_candidates[0]) ?? "");
          setYColumn((latlon ? result.lat_candidates[0] : result.northing_candidates[0]) ?? "");
        })
        .catch((failure) => setError(messageOf(failure, "Could not inspect the columns.")));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool, fileId, query.sheet]);

  const change = (next: Partial<TableQuery>) => setQuery((previous) => ({ ...previous, page: 1, ...next }));

  function switchSheet(sheetName: string, rawView: Partial<TableQuery> | undefined) {
    const view = rawView ?? {};
    setSearchText(view.search ?? "");
    setCollarColumn("");
    setWaterColumn("");
    setCoordinates(null);
    setDistances(null);
    setQuery({
      sheet: sheetName,
      page: view.page ?? 1,
      pageSize: view.pageSize ?? 50,
      search: view.search ?? "",
      sort: view.sort ?? "",
      desc: view.desc ?? false,
      filters: view.filters ?? [],
    });
  }

  function sortBy(column: string) {
    change({ sort: column, desc: query.sort === column ? !query.desc : false });
  }

  /**
   * Adds a filter from the two boxes. The first box takes any typed text, like the Value box.
   * A name that is not a column is kept and reported by the table, so it can be removed with ×.
   */
  function addFilter() {
    const column = draft.column.trim();
    const needsValue = OPERATORS.find((item) => item.value === draft.op)?.needsValue ?? true;

    if (!column || (needsValue && draft.value.trim() === "")) return;

    change({ filters: [...query.filters, { ...draft, column, value: needsValue ? draft.value.trim() : "" }] });
    setDraft({ ...draft, value: "" });
  }

  async function toggleSummary() {
    setShowSummary((open) => !open);
    if (summary) return;

    try {
      setSummary((await getProfile(fileId)).sheets);
    } catch (failure) {
      setError(messageOf(failure, "Could not load the column summary."));
    }
  }

  async function exportNow() {
    try {
      await downloadTable(fileId, query, query.sheet || file?.name || "data", exportFormat);
    } catch (failure) {
      setError(messageOf(failure, "Could not export the table."));
    }
  }

  async function reload() {
    setLoading(true);

    try {
      setTable(await getTable(fileId, query));
      setSheetsList((previous) => previous.map((sheet) => (sheet.name === query.sheet ? { ...sheet, cleaned: true } : sheet)));
    } catch (failure) {
      setError(messageOf(failure, "Could not reload the table."));
    } finally {
      setLoading(false);
    }
  }

  function buildStep(): TransformStep | null {
    if (cleanOp === "drop_column") return cleanColumns.length ? { op: "drop_column", columns: cleanColumns } : null;
    if (cleanOp === "drop_rows_with_only") return cleanColumns.length ? { op: "drop_rows_with_only", columns: cleanColumns, mode: cleanMode } : null;
    if (cleanOp === "rename_column") return cleanColumn && cleanTo.trim() ? { op: "rename_column", column: cleanColumn, to: cleanTo.trim() } : null;
    if (cleanOp === "drop_duplicates") return { op: "drop_duplicates" };
    if (cleanOp === "drop_empty_rows") return { op: "drop_empty_rows" };
    if (cleanOp === "drop_empty_columns") return { op: "drop_empty_columns" };
    if (cleanOp === "cast_type") return cleanColumn ? { op: "cast_type", column: cleanColumn, type: cleanType as "number" | "text" | "date" } : null;
    if (cleanOp === "fill_missing") {
      if (!cleanColumn) return null;
      if (cleanFillMethod === "value" && !cleanValue.trim()) return null;
      return { op: "fill_missing", column: cleanColumn, method: cleanFillMethod, value: cleanFillMethod === "value" ? cleanValue.trim() : undefined };
    }
    return null;
  }

  async function applyClean() {
    const step = buildStep();
    if (!step) return;

    setCleanBusy(true);
    setError("");
    const rowsBefore = table?.all_rows ?? 0;

    try {
      const result = await addTransform(fileId, query.sheet, step);
      setTransformsList((previous) => [...previous, step]);
      setCleanTo("");
      setCleanValue("");
      setCleanColumns([]);
      await reload();

      if (step.op === "drop_rows_with_only") {
        const removed = rowsBefore - result.preview.all_rows;
        const rule = step.mode === "incomplete" ? "had a blank in" : "held only";
        setNotice(
          removed > 0
            ? `${removed.toLocaleString()} row(s) deleted: they ${rule} ${step.columns.join(", ")}.`
            : "No rows were deleted. Check the chosen columns, or try the other option.",
        );
      } else if (result.skipped_steps.length) {
        setNotice(`Some earlier steps no longer apply: ${result.skipped_steps.map((item) => item.reason).join("; ")}`);
      }
    } catch (failure) {
      setError(messageOf(failure, "Could not apply that step."));
    } finally {
      setCleanBusy(false);
    }
  }

  async function removeStep(index: number) {
    const next = transforms.filter((_, position) => position !== index);
    setCleanBusy(true);

    try {
      await setTransforms(fileId, query.sheet, next);
      setTransformsList(next);
      await reload();
    } catch (failure) {
      setError(messageOf(failure, "Could not update the steps."));
    } finally {
      setCleanBusy(false);
    }
  }

  async function clearAllSteps() {
    if (!window.confirm("Remove every cleaning and shaping step for this sheet?")) return;

    setCleanBusy(true);

    try {
      await clearTransforms(fileId, query.sheet);
      setTransformsList([]);
      await reload();
    } catch (failure) {
      setError(messageOf(failure, "Could not clear the steps."));
    } finally {
      setCleanBusy(false);
    }
  }

  // Elevation = collar column minus water column, for every row. Python does the arithmetic,
  // skips any row where either value is missing, and writes the result to the elevation column.
  async function calculateElevation() {
    if (!collarColumn || !waterColumn || collarColumn === waterColumn) return;

    const name = elevationColumn.trim() || "Elevation";

    setElevationBusy(true);
    setError("");

    try {
      await addElevation(fileId, query.sheet, collarColumn, waterColumn, name);
      setTransformsList((previous) => [
        ...previous,
        { op: "calculate_elevation", collar_column: collarColumn, water_column: waterColumn, new_column: name },
      ]);
      await reload();
      setNotice(`"${name}" = "${collarColumn}" − "${waterColumn}" for every row. Rows with a missing value are left blank.`);
    } catch (failure) {
      setError(messageOf(failure, "Could not calculate the elevation."));
    } finally {
      setElevationBusy(false);
    }
  }

  async function compareLocations() {
    if (!coordIdColumn || !xColumn || !yColumn) return;

    setCoordBusy(true);
    setError("");

    try {
      setDistances(await getDistances(fileId, query.sheet, coordIdColumn, xColumn, yColumn, coordKind));
    } catch (failure) {
      setError(messageOf(failure, "Could not compare the borehole locations."));
    } finally {
      setCoordBusy(false);
    }
  }

  // Chat mode: hands the viewed rows and the distance tables to the chat, then returns to it.
  async function backToChat() {
    if (!table || !query.sheet) {
      onBack();
      return;
    }

    setSending(true);
    setError("");

    try {
      const settings =
        distances && coordIdColumn && xColumn && yColumn
          ? { id_column: coordIdColumn, x_column: xColumn, y_column: yColumn, kind: coordKind }
          : null;

      const result = await buildChatAttachment(fileId, query, settings);

            setActiveDataset({ fileId, fileName: file?.name ?? "", sheet: result.sheet });
      saveExplorerAttachment({
        fileName: file?.name ?? "",
        sheet: result.sheet,
        createdAt: new Date().toISOString(),
        parts: result.parts,
      });

      onBack();
    } catch (failure) {
      setError(messageOf(failure, "Could not prepare the data for the chat."));
      setSending(false);
    }
  }

  // Analytics mode: passes the chosen file and sheet to Analytics. Nothing is sent to the chat.
  function loadIntoAnalytics() {
    if (!fileId || !query.sheet) {
      onBack();
      return;
    }

    onLoadIntoAnalytics?.({ fileId, fileName: file?.name ?? "", sheet: query.sheet });
    onBack();
  }

  // The one action that hands the data onward. Which one depends on where the explorer was opened.
  function loadData() {
    if (mode === "analytics") loadIntoAnalytics();
    else backToChat();
  }

  const operatorNeedsValue = OPERATORS.find((item) => item.value === draft.op)?.needsValue ?? true;

  return (
    <div className="surface" style={{ padding: 24, display: "grid", gap: 14, alignContent: "start", minWidth: 0 }}>
      <ScrollbarTheme />

      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, color: "#eef6f8" }}>Data Explorer</h1>
          <p style={{ ...muted, marginTop: 4 }}>Browse, clean, shape and derive from the real rows of your file.</p>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {mode === "analytics" && (
            <button className="secondary-button" onClick={onBack} title="Minimize and return to Analytics">
              Minimize
            </button>
          )}
          <button className="primary-button" onClick={loadData} disabled={sending}>
            {mode === "analytics" ? "Load into analytics" : sending ? "Preparing…" : "Load data into chat"}
          </button>
        </div>
      </div>

      {stored.loading && <small style={muted}>Loading your files…</small>}

      {stored.data && files.length === 0 && <small style={muted}>Upload a CSV or Excel file to explore its data.</small>}

      {files.length > 0 && (
        <select aria-label="File" value={fileId} onChange={(event) => setFileId(event.target.value)} style={{ ...inputStyle, maxWidth: 480 }}>
          {files.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      )}

      {files.length > 0 && table === null && !loading && !error && <small style={muted}>Reading {file?.name ?? "the file"}…</small>}

      {sheets.length > 1 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {sheets.map((sheet) => (
            <button
              key={sheet.name}
              className={sheet.name === query.sheet ? "primary-button" : "secondary-button"}
              style={{ padding: "5px 12px", fontSize: 12 }}
              onClick={() => switchSheet(sheet.name, sheet.view)}
            >
              {sheet.name} ({sheet.rows.toLocaleString()}){sheet.cleaned ? " ✓" : ""}
            </button>
          ))}
        </div>
      )}

      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}

      {notice && <small style={{ ...muted, color: "#d6a536" }}>{notice}</small>}

      {table && (
        <FormulasRibbon
          tool={tool}
          onTool={setTool}
          transformsCount={transforms.length}
          showSummary={showSummary}
          onToggleSummary={toggleSummary}
          columns={table.columns}
          fileId={fileId}
          sheet={query.sheet}
          onApplied={afterOperation}
        />
      )}

      {/* ---------------------------------------------------------- Clean & shape */}

      {tool === "clean" && (
        <div style={panelStyle}>
          <strong style={{ fontSize: 13 }}>Clean &amp; shape</strong>
          <small style={muted}>Steps apply in order and are saved automatically. They are there next time you open this file.</small>

          {transforms.length > 0 && (
            <div style={{ display: "grid", gap: 6 }}>
              {transforms.map((step, index) => (
                <div key={index} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12 }}>
                  <span style={{ flex: 1 }}>
                    {index + 1}. {describeStep(step)}
                  </span>
                  <button className="secondary-button" style={{ padding: "3px 9px", fontSize: 11 }} disabled={cleanBusy} onClick={() => removeStep(index)}>
                    Remove
                  </button>
                </div>
              ))}
              <button
                className="secondary-button"
                style={{ padding: "4px 10px", fontSize: 11, justifySelf: "start" }}
                disabled={cleanBusy}
                onClick={clearAllSteps}
              >
                Clear all steps
              </button>
            </div>
          )}

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", borderTop: "1px solid var(--border)", paddingTop: 10 }}>
            <select value={cleanOp} onChange={(event) => setCleanOp(event.target.value)} style={inputStyle}>
              {CLEAN_OPS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>

            {(cleanOp === "drop_column" || cleanOp === "drop_rows_with_only") && table && (
              <>
                <ColumnChecklist columns={table.columns} selected={cleanColumns} onChange={setCleanColumns} />
                {cleanOp === "drop_rows_with_only" && (
                  <select value={cleanMode} onChange={(event) => setCleanMode(event.target.value as "only_these" | "incomplete")} style={inputStyle}>
                    <option value="only_these">Delete rows where only these have values</option>
                    <option value="incomplete">Keep only complete rows</option>
                  </select>
                )}
              </>
            )}

            {["rename_column", "cast_type", "fill_missing"].includes(cleanOp) && (
              <select value={cleanColumn} onChange={(event) => setCleanColumn(event.target.value)} style={inputStyle}>
                <option value="">Choose a column…</option>
                {table?.columns.map((column) => (
                  <option key={column} value={column}>
                    {column}
                  </option>
                ))}
              </select>
            )}

            {cleanOp === "rename_column" && (
              <input placeholder="New name" value={cleanTo} onChange={(event) => setCleanTo(event.target.value)} style={inputStyle} />
            )}

            {cleanOp === "cast_type" && (
              <select value={cleanType} onChange={(event) => setCleanType(event.target.value)} style={inputStyle}>
                {CAST_TYPES.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            )}

            {cleanOp === "fill_missing" && (
              <>
                <select value={cleanFillMethod} onChange={(event) => setCleanFillMethod(event.target.value as typeof cleanFillMethod)} style={inputStyle}>
                  {FILL_METHODS.map((item) => (
                    <option key={item.value} value={item.value}>
                      With {item.label}
                    </option>
                  ))}
                </select>
                {cleanFillMethod === "value" && (
                  <input placeholder="Value" value={cleanValue} onChange={(event) => setCleanValue(event.target.value)} style={inputStyle} />
                )}
              </>
            )}

            <button className="primary-button" disabled={cleanBusy} onClick={applyClean}>
              Apply
            </button>
          </div>
        </div>
      )}

      {/* ---------------------------------------------------------- Calculate elevation */}

      {tool === "elevation" && table && (
        <div style={panelStyle}>
          <strong style={{ fontSize: 13 }}>Calculate elevation</strong>
          <small style={muted}>
            Elevation = collar column − water column, calculated for every row. A row with a missing value in either column is
            skipped and left blank. The result goes in the column named below, placed directly after the water column; if that
            column doesn&apos;t exist it is created.
          </small>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
              Collar column
              <select value={collarColumn} onChange={(event) => setCollarColumn(event.target.value)} style={inputStyle}>
                <option value="">Choose…</option>
                {table.columns
                  .filter((column) => column !== waterColumn)
                  .map((column) => (
                    <option key={column} value={column}>
                      {column}
                    </option>
                  ))}
              </select>
            </label>

            <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
              Water column
              <select value={waterColumn} onChange={(event) => setWaterColumn(event.target.value)} style={inputStyle}>
                <option value="">Choose…</option>
                {table.columns
                  .filter((column) => column !== collarColumn)
                  .map((column) => (
                    <option key={column} value={column}>
                      {column}
                    </option>
                  ))}
              </select>
            </label>

            <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
              Elevation column
              <input value={elevationColumn} onChange={(event) => setElevationColumn(event.target.value)} style={inputStyle} />
            </label>

            <button className="primary-button" disabled={elevationBusy || !collarColumn || !waterColumn} onClick={calculateElevation}>
              Calculate
            </button>
          </div>
        </div>
      )}

      {/* ---------------------------------------------------------- Compare locations */}

      {tool === "coordinates" && (
        <div style={panelStyle}>
          <strong style={{ fontSize: 13 }}>Compare locations</strong>
          <small style={muted}>For each borehole, a table lists every other borehole with its distance in metres, nearest first.</small>

          {!coordinates ? (
            <small style={muted}>Looking at the columns…</small>
          ) : (
            <>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
                  Borehole id
                  <select value={coordIdColumn} onChange={(event) => setCoordIdColumn(event.target.value)} style={inputStyle}>
                    {Array.from(new Set([...coordinates.id_candidates, ...(table?.columns ?? [])])).map((column) => (
                      <option key={column} value={column}>
                        {column}
                      </option>
                    ))}
                  </select>
                </label>

                <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
                  Coordinates are
                  <select value={coordKind} onChange={(event) => setCoordKind(event.target.value as "latlon" | "projected")} style={inputStyle}>
                    <option value="latlon">Latitude / longitude</option>
                    <option value="projected">Easting / northing (already in metres)</option>
                  </select>
                </label>

                <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
                  {coordKind === "latlon" ? "Longitude" : "Easting"}
                  <select value={xColumn} onChange={(event) => setXColumn(event.target.value)} style={inputStyle}>
                    <option value="">Choose…</option>
                    {(coordKind === "latlon" ? coordinates.lon_candidates : coordinates.easting_candidates).concat(table?.columns ?? []).map((column) => (
                      <option key={column} value={column}>
                        {column}
                      </option>
                    ))}
                  </select>
                </label>

                <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
                  {coordKind === "latlon" ? "Latitude" : "Northing"}
                  <select value={yColumn} onChange={(event) => setYColumn(event.target.value)} style={inputStyle}>
                    <option value="">Choose…</option>
                    {(coordKind === "latlon" ? coordinates.lat_candidates : coordinates.northing_candidates).concat(table?.columns ?? []).map((column) => (
                      <option key={column} value={column}>
                        {column}
                      </option>
                    ))}
                  </select>
                </label>

                <button className="primary-button" disabled={coordBusy || !coordIdColumn || !xColumn || !yColumn} onClick={compareLocations}>
                  Compare
                </button>
              </div>

              {distances && <DistanceTables result={distances} labels={coordKind === "latlon" ? ["Lon", "Lat"] : ["E", "N"]} />}
            </>
          )}
        </div>
      )}

      {/* ---------------------------------------------------------- Browse (search, filters, table) */}

      <form
        style={{ display: "flex", gap: 8, flexWrap: "wrap" }}
        onSubmit={(event) => {
          event.preventDefault();
          change({ search: searchText });
        }}
      >
        <input
          aria-label="Search rows"
          placeholder="Search all columns…"
          value={searchText}
          onChange={(event) => setSearchText(event.target.value)}
          style={{ ...inputStyle, flex: 1, minWidth: 200 }}
        />
        <button className="secondary-button" type="submit">
          Search
        </button>
        {query.search && (
          <button
            className="secondary-button"
            type="button"
            onClick={() => {
              setSearchText("");
              change({ search: "" });
            }}
          >
            Clear
          </button>
        )}
        <select aria-label="Rows per page" value={query.pageSize} onChange={(event) => change({ pageSize: Number(event.target.value) })} style={inputStyle}>
          {PAGE_SIZES.map((size) => (
            <option key={size} value={size}>
              {size} rows
            </option>
          ))}
        </select>
        <select aria-label="Export format" value={exportFormat} onChange={(event) => setExportFormat(event.target.value as ExportFormat)} style={inputStyle}>
          {EXPORT_FORMATS.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
        <button className="secondary-button" type="button" onClick={exportNow} disabled={!table}>
          Export
        </button>
      </form>

      {table && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <input
            aria-label="Filter column"
            placeholder="Column name"
            autoComplete="off"
            value={draft.column}
            onChange={(event) => setDraft({ ...draft, column: event.target.value })}
            onKeyDown={(event) => event.key === "Enter" && addFilter()}
            style={{ ...inputStyle, minWidth: 160 }}
          />
          <datalist id="filter-columns">
            {table.columns.map((column) => (
              <option key={column} value={column} />
            ))}
          </datalist>

          <select aria-label="Filter operator" value={draft.op} onChange={(event) => setDraft({ ...draft, op: event.target.value })} style={inputStyle}>
            {OPERATORS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>

          {operatorNeedsValue && (
            <input
              aria-label="Filter value"
              placeholder="Value"
              value={draft.value}
              onChange={(event) => setDraft({ ...draft, value: event.target.value })}
              onKeyDown={(event) => event.key === "Enter" && addFilter()}
              style={{ ...inputStyle, minWidth: 120 }}
            />
          )}

          <button className="secondary-button" type="button" onClick={addFilter}>
            Add filter
          </button>
        </div>
      )}

      {query.filters.length > 0 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {query.filters.map((filter, index) => (
            <span key={index} style={{ padding: "3px 10px", borderRadius: 14, border: "1px solid #39b9b2", fontSize: 11 }}>
              {filter.column} {OPERATORS.find((item) => item.value === filter.op)?.label} {filter.value}{" "}
              <button
                type="button"
                aria-label="Remove filter"
                onClick={() => change({ filters: query.filters.filter((_, position) => position !== index) })}
                style={{ background: "none", border: "none", color: "inherit", cursor: "pointer" }}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      {showSummary && (
        <div style={{ overflow: "auto", maxHeight: "40dvh", border: "1px solid var(--border)", borderRadius: 10 }}>
          {!summary ? (
            <small style={{ ...muted, padding: 12, display: "block" }}>Calculating the statistics…</small>
          ) : (
            <table style={{ borderCollapse: "collapse", fontSize: 12, minWidth: "100%" }}>
              <thead>
                <tr>
                  {["Column", "Type", "Missing", "Unique", "Min", "Median", "Mean", "Max"].map((heading) => (
                    <th key={heading} style={cell(true)}>
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(summary.find((sheet) => sheet.sheet === query.sheet)?.column_profiles ?? []).map((column) => (
                  <tr key={column.name}>
                    <td style={cell(false)}>{column.name}</td>
                    <td style={cell(false)}>{column.type}</td>
                    <td style={cell(false)}>
                      {column.missing.toLocaleString()} ({column.missing_percent}%)
                    </td>
                    <td style={cell(false)}>{column.unique.toLocaleString()}</td>
                    <td style={cell(false)}>{column.min ?? ""}</td>
                    <td style={cell(false)}>{column.median ?? ""}</td>
                    <td style={cell(false)}>{column.mean ?? ""}</td>
                    <td style={cell(false)}>{column.max ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {table && (
        <small style={muted}>
          {table.total_rows.toLocaleString()} {query.search || query.filters.length ? `of ${table.all_rows.toLocaleString()} ` : ""}rows · page{" "}
          {table.page} of {table.pages.toLocaleString()}
          {loading ? " · loading…" : ""}
        </small>
      )}

      {!table && loading && <small style={muted}>Reading the file… a large file can take a minute.</small>}

      {table && (
        <SelectableTable
          table={table}
          sort={query.sort}
          desc={query.desc}
          onSort={sortBy}
          onSortDirection={(column, descending) => change({ sort: column, desc: descending })}
          onRenameColumn={async (column, to) => {
            await renameColumn(fileId, query.sheet, column, to);
            afterOperation();
          }}
          onDeleteRows={async (rows) => {
            await deleteRows(fileId, query.sheet, rows);
            afterOperation();
          }}
          onDeleteColumn={async (column) => {
            await removeColumn(fileId, query.sheet, column);
            afterOperation();
          }}
          onAction={(id, selection) => setAction({ id: id as ActionId, selection })}
          onExport={(format) =>
            downloadTable(fileId, query, query.sheet || file?.name || "data", format).catch((failure) =>
              setError(messageOf(failure, "Could not export the table.")),
            )
          }
          onSendToChat={loadData}
        />
      )}

      {table && action && (
        <OperationsDialog
          actionId={action.id}
          selection={action.selection}
          fileId={fileId}
          sheet={query.sheet}
          columns={table.columns}
          onClose={() => setAction(null)}
          onApplied={afterOperation}
          onExportView={exportNow}
          onSendToChat={loadData}
        />
      )}

      {table && table.pages > 1 && (
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <button className="secondary-button" disabled={table.page <= 1} onClick={() => setQuery({ ...query, page: 1 })}>
            « First
          </button>
          <button className="secondary-button" disabled={table.page <= 1} onClick={() => setQuery({ ...query, page: table.page - 1 })}>
            ‹ Previous
          </button>
          <small style={muted}>
            Page {table.page} of {table.pages.toLocaleString()}
          </small>
          <button className="secondary-button" disabled={table.page >= table.pages} onClick={() => setQuery({ ...query, page: table.page + 1 })}>
            Next ›
          </button>
          <button className="secondary-button" disabled={table.page >= table.pages} onClick={() => setQuery({ ...query, page: table.pages })}>
            Last »
          </button>
        </div>
      )}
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
  ...(head ? { position: "sticky" as const, top: 0, background: "#0f1d24", color: "#eef6f8", zIndex: 1 } : {}),
});

const panelStyle = {
  display: "grid" as const,
  gap: 10,
  padding: 14,
  borderRadius: 10,
  border: "1px solid var(--border)",
};