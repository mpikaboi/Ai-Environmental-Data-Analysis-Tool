"use client";

import { useState } from "react";
import type { ChartResult, ChartSpec } from "../../lib/charts";
import { saveExplorerAttachment } from "../../lib/explorerHandoff";
import { muted } from "./viewKit";

/** The chat gets at most this many statistic rows; the CSV always has them all. */
const MAX_CHAT_ROWS = 40;

type Props = {
  result: ChartResult;
  label: string;
  fileName: string;
  sheet: string;
  spec: ChartSpec;
  onSendToChat: () => void;
};

function safeName(text: string) {
  return text.replace(/[^a-z0-9-_]+/gi, "_").replace(/^_+|_+$/g, "").slice(0, 80) || "chart";
}

function csvCell(value: unknown) {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function downloadFile(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement("a");

  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

/** The chart's settings and statistics as plain text, for the chat to read. */
function summaryText({ result, label, fileName, sheet, spec }: Props, columns: string[]): string {
  const lines: string[] = [];

  lines.push(`Chart: ${label}`);
  lines.push(`Dataset: ${fileName || "unknown"}${sheet ? ` · sheet ${sheet}` : ""}`);

  const roles = [
    ["X", spec.x],
    ["Y", spec.y],
    ["Z", spec.z],
    ["Time", spec.time],
    ["Colour", spec.colour],
    ["Size", spec.size],
  ].filter(([, value]) => value);

  if (roles.length) lines.push(roles.map(([role, value]) => `${role} = ${value}`).join(", "));
  if (spec.aggregate) lines.push(`Summarised with: ${spec.aggregate}`);

  if (spec.filters?.length) {
    lines.push(`Filters: ${spec.filters.map((item) => `${item.column} ${item.op} ${item.value}`).join("; ")}`);
  }

  lines.push(`Rows used: ${(result.rows_used ?? 0).toLocaleString()} of ${(result.rows_total ?? 0).toLocaleString()}`);

  if (result.stats.length) {
    lines.push("Statistics:");
    lines.push(columns.join(" | "));

    result.stats.slice(0, MAX_CHAT_ROWS).forEach((row) => {
      lines.push(columns.map((column) => (row[column] ?? "").toString()).join(" | "));
    });

    if (result.stats.length > MAX_CHAT_ROWS) {
      lines.push(`… and ${result.stats.length - MAX_CHAT_ROWS} more rows (the CSV export has all of them).`);
    }
  }

  if (result.warnings.length) lines.push(`Warnings: ${result.warnings.join(" ")}`);

  return lines.join("\n");
}

/** Export and send-to-chat actions for a built chart. */
export function ChartActions(props: Props) {
  const { result, label, fileName, sheet, onSendToChat } = props;
  const [notice, setNotice] = useState("");

  const columns = Array.from(new Set(result.stats.flatMap((row) => Object.keys(row))));
  const hasData = result.stats.length > 0;

  function exportCsv() {
    if (!hasData) {
      setNotice("This chart has no statistics table to export.");
      return;
    }

    const lines = [columns.map(csvCell).join(",")];
    result.stats.forEach((row) => lines.push(columns.map((column) => csvCell(row[column])).join(",")));

    const name = `${safeName(`${fileName || "data"}-${label}`)}.csv`;
    downloadFile(name, lines.join("\n"), "text/csv;charset=utf-8");
    setNotice(`Downloaded ${name} (${result.stats.length} rows).`);
  }

  function sendToChat() {
    saveExplorerAttachment({
      fileName,
      sheet: sheet || "first sheet",
      createdAt: new Date().toISOString(),
      parts: [
        {
          title: `Chart: ${label}`,
          text: summaryText(props, columns),
          rows_total: result.rows_total ?? 0,
          rows_included: result.rows_used ?? 0,
          truncated: result.stats.length > MAX_CHAT_ROWS,
        },
      ],
    });

    onSendToChat();
  }

  return (
    <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
      <span style={{ ...muted, fontSize: 12 }}>Chart output:</span>

      <button type="button" className="secondary-button" onClick={exportCsv} disabled={!hasData}>
        Export data (CSV)
      </button>

      <button type="button" className="primary-button" onClick={sendToChat}>
        Send to chat
      </button>

      <small style={muted}>Chart image: use the camera icon at the top right of the chart.</small>

      {notice && <small style={muted}>{notice}</small>}
    </div>
  );
}