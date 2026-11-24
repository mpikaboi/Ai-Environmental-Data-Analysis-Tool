"use client";

// Display components for stored analysis results and assembled report blocks.
// Used by the Saved Analyses screen and by the report preview, so a number looks
// the same wherever it appears.

import type { CSSProperties, ReactNode } from "react";
import {
  formatNumber,
  type FindingData,
  type Origin,
  type ReportBlock,
  type StatisticsData,
} from "../../lib/reports";
import { formatBytes, formatDate, muted } from "./shared";

// ------------------------------------------------------------------ labels

const ORIGIN_LABEL: Record<Exclude<Origin, "template">, { text: string; color: string }> = {
  calculated: { text: "Calculated", color: "#2bb3a0" },
  recorded: { text: "Recorded finding", color: "#4a95d6" },
  ai_interpretation: { text: "AI-generated", color: "#c99a3d" },
};

/** Says whether a result was measured/calculated, recorded, or written by the AI. */
export function OriginBadge({ origin }: { origin: Origin }) {
  if (origin === "template") return null;

  const { text, color } = ORIGIN_LABEL[origin];

  return (
    <span
      style={{
        display: "inline-block",
        padding: "2px 7px",
        borderRadius: 999,
        border: `1px solid ${color}`,
        color,
        fontSize: 9,
        fontWeight: 700,
        letterSpacing: 0.3,
        whiteSpace: "nowrap",
      }}
    >
      {text}
    </span>
  );
}

// --------------------------------------------------------------- rich text

function inline(value: string): ReactNode[] {
  return value.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4)
      return <strong key={index}>{part.slice(2, -2)}</strong>;

    if (part.startsWith("`") && part.endsWith("`") && part.length > 2)
      return <code key={index}>{part.slice(1, -1)}</code>;

    if (part.startsWith("*") && part.endsWith("*") && part.length > 2)
      return <em key={index}>{part.slice(1, -1)}</em>;

    return part;
  });
}

/** Renders the markdown subset the AI writes: headings, lists, tables, bold, italics and code. */
export function RichText({ content }: { content: string }) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];

  let paragraph: string[] = [];
  let items: string[] = [];
  let listType: "ul" | "ol" | null = null;

  const flushParagraph = () => {
    if (paragraph.length) {
      blocks.push(<p key={`p-${blocks.length}`}>{inline(paragraph.join(" "))}</p>);
      paragraph = [];
    }
  };

  const flushList = () => {
    if (items.length && listType) {
      const children = items.map((item, index) => <li key={index}>{inline(item)}</li>);

      blocks.push(
        listType === "ol" ? (
          <ol key={`l-${blocks.length}`}>{children}</ol>
        ) : (
          <ul key={`l-${blocks.length}`}>{children}</ul>
        )
      );
    }

    items = [];
    listType = null;
  };

  const cells = (row: string) =>
    row
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((cell) => cell.trim());

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();

    if (!raw) {
      flushParagraph();
      flushList();
      continue;
    }

    if (raw.includes("|") && i + 1 < lines.length && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1])) {
      flushParagraph();
      flushList();

      const headers = cells(raw);
      const rows: string[][] = [];
      i++;

      while (i + 1 < lines.length && lines[i + 1].trim().includes("|")) {
        i++;
        rows.push(cells(lines[i].trim()));
      }

      blocks.push(
        <div className="report-table-wrap" key={`t-${blocks.length}`}>
          <table className="report-table">
            <thead>
              <tr>
                {headers.map((header, index) => (
                  <th key={index}>{inline(header)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {headers.map((_, column) => (
                    <td key={column}>{inline(row[column] || "—")}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    const heading = raw.match(/^(#{1,4})\s+(.+)$/);

    if (heading) {
      flushParagraph();
      flushList();

      const level = heading[1].length;
      const value = inline(heading[2].replace(/\*\*/g, ""));

      // Report sections already use h2, so the AI's headings start one level lower.
      if (level <= 2) blocks.push(<h3 key={`h-${blocks.length}`}>{value}</h3>);
      else blocks.push(<h4 key={`h-${blocks.length}`}>{value}</h4>);
      continue;
    }

    if (/^[-*•]\s+/.test(raw)) {
      flushParagraph();
      if (listType && listType !== "ul") flushList();
      listType = "ul";
      items.push(raw.replace(/^[-*•]\s+/, ""));
      continue;
    }

    if (/^\d+[.)]\s+/.test(raw)) {
      flushParagraph();
      if (listType && listType !== "ol") flushList();
      listType = "ol";
      items.push(raw.replace(/^\d+[.)]\s+/, ""));
      continue;
    }

    flushList();
    paragraph.push(raw);
  }

  flushParagraph();
  flushList();

  return <div className="report-body">{blocks.length ? blocks : <p>{content}</p>}</div>;
}

// -------------------------------------------------------- statistics table

export function StatTable({ stats }: { stats: StatisticsData }) {
  const hasText = stats.columns.some((column) => !column.numeric);
  const shown = stats.columns.length;

  return (
    <div>
      <p style={{ ...muted, fontSize: 11, marginBottom: 8 }}>
        <strong style={{ color: "var(--foreground)" }}>{stats.source_file}</strong> ·{" "}
        {formatNumber(stats.rows)} rows × {formatNumber(stats.column_count)} columns ·{" "}
        {formatNumber(stats.missing_cells)} missing cells · {formatNumber(stats.duplicate_rows)} duplicate rows
        {shown < stats.column_count ? ` · first ${shown} columns shown` : ""}
      </p>

      <div className="report-table-wrap" style={{ marginTop: 0 }}>
        <table className="report-table">
          <thead>
            <tr>
              <th>Column</th>
              <th>Type</th>
              <th>Count</th>
              <th>Missing</th>
              <th>Mean</th>
              <th>Std dev</th>
              <th>Min</th>
              <th>Median</th>
              <th>Max</th>
              <th>Outliers (IQR)</th>
              {hasText && <th>Top values</th>}
            </tr>
          </thead>
          <tbody>
            {stats.columns.map((column) => (
              <tr key={column.name}>
                <td>
                  <strong>{column.name}</strong>
                </td>
                <td>{column.dtype}</td>
                <td>{formatNumber(column.count)}</td>
                <td>{formatNumber(column.missing)}</td>
                <td>{formatNumber(column.mean)}</td>
                <td>{formatNumber(column.std)}</td>
                <td>{formatNumber(column.min)}</td>
                <td>{formatNumber(column.median)}</td>
                <td>{formatNumber(column.max)}</td>
                <td>{column.outliers === null ? "—" : formatNumber(column.outliers)}</td>
                {hasText && (
                  <td>
                    {column.numeric
                      ? "—"
                      : column.top_values.length
                        ? column.top_values
                            .slice(0, 3)
                            .map((item) => `${item.value} (${item.count})`)
                            .join(", ")
                        : `${formatNumber(column.unique)} unique`}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ----------------------------------------------------------------- findings

export function FindingView({ finding }: { finding: FindingData }) {
  const value =
    finding.value === null
      ? null
      : typeof finding.value === "number"
        ? formatNumber(finding.value)
        : finding.value;

  const evidence = [
    finding.evidence.source_file,
    finding.evidence.source_column,
    finding.evidence.sample_count !== null ? `${formatNumber(finding.evidence.sample_count)} samples` : null,
  ].filter(Boolean);

  return (
    <div style={{ display: "grid", gap: 4 }}>
      <strong style={{ fontSize: 12 }}>{finding.finding}</strong>

      {finding.metric && value !== null && (
        <span style={{ fontSize: 12 }}>
          {finding.metric}: <strong>{value}</strong>
          {finding.unit ? ` ${finding.unit}` : ""}
        </span>
      )}

      {finding.interpretation && finding.interpretation !== finding.finding && (
        <span style={{ ...muted, lineHeight: 1.6 }}>{finding.interpretation}</span>
      )}

      {evidence.length > 0 && <small style={{ ...muted, fontSize: 10 }}>Evidence: {evidence.join(" · ")}</small>}
    </div>
  );
}

// ------------------------------------------------------------ report blocks

const card: CSSProperties = {
  border: "1px solid var(--border)",
  borderRadius: 10,
  background: "var(--row-bg)",
  padding: "12px 14px",
};

export function BlockView({ block }: { block: ReportBlock }) {
  switch (block.type) {
    case "cover":
      return (
        <div style={{ ...card, padding: "22px 20px", display: "grid", gap: 6 }}>
          <span style={{ color: "var(--muted)", fontSize: 9, letterSpacing: 1.4 }}>
            {block.template.toUpperCase()}
          </span>
          <strong style={{ fontSize: 22, lineHeight: 1.25 }}>{block.title}</strong>
          <span style={muted}>
            {formatDate(block.generated_at)}
            {block.project ? ` · Project: ${block.project}` : ""}
          </span>
          {block.analyses.length > 0 && (
            <span style={{ ...muted, lineHeight: 1.6 }}>Based on: {block.analyses.join("; ")}</span>
          )}
        </div>
      );

    case "key_figures":
      return (
        <div style={card}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
            <span style={{ color: "var(--muted)", fontSize: 9, letterSpacing: 1.3 }}>KEY FIGURES</span>
            <OriginBadge origin={block.origin} />
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))",
              gap: 10,
            }}
          >
            {block.items.map((item) => (
              <div key={item.label}>
                <div style={{ fontSize: 18, fontWeight: 700 }}>{item.value}</div>
                <small style={{ ...muted, fontSize: 10 }}>{item.label}</small>
              </div>
            ))}
          </div>
        </div>
      );

    case "stat_table":
      return (
        <div style={{ display: "grid", gap: 6 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <OriginBadge origin={block.origin} />
            <small style={{ ...muted, fontSize: 10 }}>From analysis “{block.analysis_title}”</small>
          </div>
          <StatTable stats={block.stats} />
        </div>
      );

    case "observation":
      return (
        <div style={{ ...card, display: "flex", gap: 10, alignItems: "flex-start" }}>
          <span style={{ flex: 1, fontSize: 12, lineHeight: 1.6 }}>{block.text}</span>
          <OriginBadge origin={block.origin} />
        </div>
      );

    case "finding":
      return (
        <div style={{ ...card, display: "flex", gap: 10, alignItems: "flex-start" }}>
          <div style={{ flex: 1 }}>
            <FindingView finding={block.finding} />
          </div>
          <OriginBadge origin={block.origin} />
        </div>
      );

    case "interpretation":
      return (
        <div style={{ ...card, display: "grid", gap: 6 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <OriginBadge origin={block.origin} />
            <small style={{ ...muted, fontSize: 10 }}>
              Analysis “{block.analysis_title}”{block.model ? ` · ${block.model}` : ""}
            </small>
          </div>
          {block.question && (
            <small style={{ ...muted, fontSize: 11 }}>
              Question: <em>{block.question}</em>
            </small>
          )}
          <RichText content={block.text} />
        </div>
      );

    case "source_files":
      return (
        <div style={{ display: "grid", gap: 8 }}>
          {block.files.map((file) => (
            <div key={`${file.name}-${file.size_bytes}`} style={{ ...card, display: "grid", gap: 3 }}>
              <strong style={{ fontSize: 12 }}>{file.name}</strong>
              <small style={{ ...muted, fontSize: 10 }}>
                {file.file_type.replace(".", "").toUpperCase() || "FILE"} · {formatBytes(file.size_bytes)} · used in{" "}
                {file.used_in.join("; ")}
              </small>
            </div>
          ))}
        </div>
      );

    case "analysis_list":
      return (
        <div style={{ display: "grid", gap: 8 }}>
          {block.items.map((item) => (
            <div key={item.analysis_id} style={{ ...card, display: "grid", gap: 3 }}>
              <strong style={{ fontSize: 12 }}>{item.title}</strong>
              <small style={{ ...muted, fontSize: 10 }}>
                Run {formatDate(item.created_at)} · {item.questions} question{item.questions === 1 ? "" : "s"}
                {item.models.length ? ` · ${item.models.join(", ")}` : ""}
              </small>
            </div>
          ))}
        </div>
      );

    case "lineage":
      return (
        <div className="report-table-wrap" style={{ marginTop: 0 }}>
          <table className="report-table">
            <thead>
              <tr>
                <th>Analysis</th>
                <th>Last updated</th>
                <th>Source files</th>
                <th>Calculated</th>
                <th>Findings</th>
                <th>AI interpretations</th>
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row) => (
                <tr key={row.analysis_id}>
                  <td>
                    <strong>{row.title}</strong>
                    <br />
                    <small style={{ color: "var(--muted)" }}>{row.analysis_id}</small>
                  </td>
                  <td>{formatDate(row.updated_at)}</td>
                  <td>{row.files.length ? row.files.join(", ") : "—"}</td>
                  <td>{row.statistical}</td>
                  <td>{row.findings}</td>
                  <td>{row.interpretations}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );

    case "note":
      return <p style={{ ...muted, lineHeight: 1.7 }}>{block.text}</p>;

    default:
      return null;
  }
}
