"use client";

import { useEffect, useState } from "react";
import {
  downloadCsv,
  getSheets,
  getTable,
  type SheetInfo,
  type TablePage,
  type TableQuery,
} from "../../lib/dataExplorer";
import { inputStyle, messageOf, muted } from "./viewKit";

/**
 * Data Explorer: browse the real rows of a CSV or Excel file.
 * Search, sort, page through and export. Nothing here comes from the AI.
 */

type TableFile = { id: string; name: string };

const PAGE_SIZES = [25, 50, 100, 250];

export function DataExplorer({
  files,
  startFileId,
  onBack,
}: {
  files: TableFile[];
  startFileId: string | null;
  onBack: () => void;
}) {
  const [fileId, setFileId] = useState(startFileId ?? files[0]?.id ?? "");
  const [sheets, setSheets] = useState<SheetInfo[]>([]);
  const [query, setQuery] = useState<TableQuery>({ sheet: "", page: 1, pageSize: 50, search: "", sort: "", desc: false });
  const [searchText, setSearchText] = useState("");
  const [table, setTable] = useState<TablePage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const file = files.find((item) => item.id === fileId);

  // A different file: load its sheets and start from the first one.
  useEffect(() => {
    if (!fileId) return;

    let current = true;

    setError("");
    setTable(null);
    setSearchText("");
    setLoading(true);

    getSheets(fileId)
      .then((result) => {
        if (!current) return;
        setSheets(result.sheets);
        setQuery({ sheet: result.sheets[0]?.name ?? "", page: 1, pageSize: 50, search: "", sort: "", desc: false });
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

  // Any change to the sheet, page, search or sort loads that page.
  useEffect(() => {
    if (!fileId || !query.sheet) return;

    let current = true;

    setLoading(true);
    setError("");

    getTable(fileId, query)
      .then((result) => current && setTable(result))
      .catch((failure) => current && setError(messageOf(failure, "Could not load the table.")))
      .finally(() => current && setLoading(false));

    return () => {
      current = false;
    };
  }, [fileId, query]);

  const change = (next: Partial<TableQuery>) => setQuery((previous) => ({ ...previous, page: 1, ...next }));

  function sortBy(column: string) {
    change({ sort: column, desc: query.sort === column ? !query.desc : false });
  }

  async function exportCsv() {
    try {
      await downloadCsv(fileId, query, `${query.sheet || file?.name || "data"}.csv`);
    } catch (failure) {
      setError(messageOf(failure, "Could not export the table."));
    }
  }

  return (
    <div className="surface" style={{ padding: 24, display: "grid", gap: 14, alignContent: "start", minWidth: 0 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, color: "#eef6f8" }}>Data Explorer</h1>
          <p style={{ ...muted, marginTop: 4 }}>The real rows of your file. Search, sort, page through and export.</p>
        </div>

        <button className="primary-button" onClick={onBack}>
          ← Back to chat
        </button>
      </div>

      {files.length === 0 && <small style={muted}>Attach a CSV or Excel file to explore its data.</small>}

      {files.length > 1 && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {files.map((item) => (
            <button key={item.id} className={item.id === fileId ? "primary-button" : "secondary-button"} onClick={() => setFileId(item.id)}>
              {item.name}
            </button>
          ))}
        </div>
      )}

      {sheets.length > 1 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {sheets.map((sheet) => (
            <button
              key={sheet.name}
              className={sheet.name === query.sheet ? "primary-button" : "secondary-button"}
              style={{ padding: "5px 12px", fontSize: 12 }}
              onClick={() => {
                setSearchText("");
                change({ sheet: sheet.name, search: "", sort: "", desc: false });
              }}
            >
              {sheet.name} ({sheet.rows.toLocaleString()})
            </button>
          ))}
        </div>
      )}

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
        <select
          aria-label="Rows per page"
          value={query.pageSize}
          onChange={(event) => change({ pageSize: Number(event.target.value) })}
          style={inputStyle}
        >
          {PAGE_SIZES.map((size) => (
            <option key={size} value={size}>
              {size} rows
            </option>
          ))}
        </select>
        <button className="secondary-button" type="button" onClick={exportCsv} disabled={!table}>
          Export CSV
        </button>
      </form>

      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}

      {table && (
        <small style={muted}>
          {table.total_rows.toLocaleString()} {query.search ? `of ${table.all_rows.toLocaleString()} ` : ""}rows · page{" "}
          {table.page} of {table.pages.toLocaleString()}
          {loading ? " · loading…" : ""}
        </small>
      )}

      {!table && loading && <small style={muted}>Reading the file… a large file can take a minute.</small>}

      {table && (
        <div style={{ overflow: "auto", maxHeight: "58dvh", border: "1px solid var(--border)", borderRadius: 10 }}>
          <table style={{ borderCollapse: "collapse", fontSize: 12, minWidth: "100%" }}>
            <thead>
              <tr>
                <th style={cell(true)}>#</th>
                {table.columns.map((column) => (
                  <th key={column} style={{ ...cell(true), cursor: "pointer" }} onClick={() => sortBy(column)} title="Sort">
                    {column}
                    {query.sort === column ? (query.desc ? " ▼" : " ▲") : ""}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row, index) => (
                <tr key={table.first_row_number + index}>
                  <td style={{ ...cell(false), color: "var(--muted, #8aa)" }}>{table.first_row_number + index}</td>
                  {row.map((value, position) => (
                    <td key={position} style={cell(false)}>
                      {value === null || value === undefined ? "" : String(value)}
                    </td>
                  ))}
                </tr>
              ))}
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
  ...(head ? { position: "sticky" as const, top: 0, background: "#0f1d24", zIndex: 1 } : {}),
});
