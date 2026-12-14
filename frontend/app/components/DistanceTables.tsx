"use client";

import type { DistanceTable, DistanceTables as Result } from "../../lib/dataExplorer";
import { muted } from "./viewKit";

/**
 * One compact table per borehole, as in the field sketch: the borehole ID and its position
 * as the heading, then every other borehole with its distance, nearest first.
 * Tables sit in a grid, about four across on a wide screen, and each scrolls inside its card.
 * "Export all" downloads every table as one CSV file.
 */
export function DistanceTables({ result, labels }: { result: Result; labels: [string, string] }) {
  // The backend sends one table per borehole. An older backend sends a different shape.
  if (!Array.isArray(result.tables)) {
    return (
      <small style={{ ...muted, color: "#d6a536" }}>
        The backend returned the old distance format. Update backend/data_engine.py and backend/data_routes.py as described, then restart the backend.
      </small>
    );
  }

  function exportAll() {
    const header = ["Borehole", `${labels[0]}`, `${labels[1]}`, "Nearest borehole", "Distance (m)"];
    const lines: string[] = [header.map(csvCell).join(",")];

    for (const table of result.tables) {
      for (const row of table.neighbours) {
        lines.push([table.hole, table.x, table.y, row.hole, row.distance_m].map(csvCell).join(","));
      }
    }

    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "borehole_distances.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div style={{ display: "grid", gap: 10, minWidth: 0 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <small style={muted}>
          {result.count.toLocaleString()} boreholes · distances in {result.unit} · nearest first
        </small>

        <button className="primary-button" style={{ padding: "5px 12px", fontSize: 12 }} type="button" onClick={exportAll}>
          Export all tables (CSV)
        </button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: 10 }}>
        {result.tables.map((table) => (
          <BoreholeCard key={table.hole} table={table} labels={labels} />
        ))}
      </div>
    </div>
  );
}

function BoreholeCard({ table, labels }: { table: DistanceTable; labels: [string, string] }) {
  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: 8, overflow: "hidden", minWidth: 0 }}>
      <div
        style={{
          padding: "5px 8px",
          background: "#0f1d24",
          color: "#eef6f8",
          fontSize: 11,
          fontWeight: 600,
          borderBottom: "1px solid var(--border)",
          lineHeight: 1.3,
        }}
      >
        {table.hole}
        <div style={{ fontWeight: 400, color: "#8aa", fontSize: 10 }}>
          {labels[0]} {table.x.toLocaleString(undefined, { maximumFractionDigits: 3 })} | {labels[1]}{" "}
          {table.y.toLocaleString(undefined, { maximumFractionDigits: 3 })}
        </div>
      </div>

      <div style={{ maxHeight: 220, overflow: "auto" }}>
        <table style={{ borderCollapse: "collapse", fontSize: 11, width: "100%" }}>
          <thead>
            <tr>
              <th style={cell(true)}>Borehole</th>
              <th style={{ ...cell(true), textAlign: "right" }}>m</th>
            </tr>
          </thead>
          <tbody>
            {table.neighbours.map((row) => (
              <tr key={row.hole}>
                <td style={cell(false)}>{row.hole}</td>
                <td style={{ ...cell(false), textAlign: "right" }}>
                  {row.distance_m.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </td>
              </tr>
            ))}
            {table.neighbours.length === 0 && (
              <tr>
                <td style={cell(false)} colSpan={2}>
                  No other boreholes.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** One CSV cell: quoted when it holds a comma, quote or line break. */
function csvCell(value: string | number): string {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const cell = (head: boolean) => ({
  padding: "3px 8px",
  borderBottom: "1px solid var(--border)",
  textAlign: "left" as const,
  whiteSpace: "nowrap" as const,
  ...(head ? { color: "#39b9b2", fontWeight: 600, background: "#0a161c", position: "sticky" as const, top: 0 } : {}),
});