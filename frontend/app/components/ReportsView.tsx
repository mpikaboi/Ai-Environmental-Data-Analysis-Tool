"use client";

import { useMemo, useState } from "react";
import type { CSSProperties, FormEvent } from "react";
import {
  ALL_SECTIONS,
  EXPORT_FORMATS,
  REPORT_TEMPLATES,
  SECTION_LABELS,
  compareVersions,
  createReport,
  deleteReport,
  exportReportVersion,
  generateReportNarrative,
  generateReportVersion,
  getReportDetail,
  listAnalysisOptions,
  listReports,
  renameReport,
  restoreReportVersion,
  templateLabel,
  type ExportFormat,
  type Origin,
  type ReportBlock,
  type ReportContent,
  type ReportSummary,
  type ReportType,
  type SectionId,
  type VersionDiff,
} from "../../lib/reports";
import { renderInline, renderMarkdownBlocks } from "./Markdown";
import {
  Empty,
  Heading,
  dangerButton,
  formatDate,
  inputStyle,
  messageOf,
  muted,
  useLoad,
} from "./viewKit";

type Props = {
  ready: boolean;
  version: number;
  onOpenChat: (id: string) => void;
};

type Mode = { name: "list" } | { name: "new" } | { name: "detail"; id: string };

const originLabel: Record<Origin, string> = {
  calculated: "Calculated",
  ai: "AI interpretation",
  recorded: "Recorded",
};

function plural(count: number, word: string) {
  if (count === 1) return `${count} ${word}`;
  return `${count} ${word.endsWith("is") ? `${word.slice(0, -2)}es` : `${word}s`}`;
}

/** Hands a generated file to the browser as a download. */
function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();

  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function OriginChip({ origin }: { origin?: Origin }) {
  if (!origin) return null;
  return <span className={`origin-chip origin-${origin}`}>{originLabel[origin]}</span>;
}

// ------------------------------------------------------------------ Router

export function ReportsView({ ready, version, onOpenChat }: Props) {
  const [mode, setMode] = useState<Mode>({ name: "list" });
  const [tick, setTick] = useState(0);

  const refresh = () => setTick((value) => value + 1);

  if (mode.name === "new") {
    return (
      <NewReport
        ready={ready}
        version={version}
        onCancel={() => setMode({ name: "list" })}
        onCreated={(id) => {
          refresh();
          setMode({ name: "detail", id });
        }}
      />
    );
  }

  if (mode.name === "detail") {
    return (
      <ReportDetailView
        key={mode.id}
        id={mode.id}
        ready={ready}
        version={version + tick}
        onBack={() => setMode({ name: "list" })}
        onChanged={refresh}
        onDeleted={() => {
          refresh();
          setMode({ name: "list" });
        }}
        onOpenChat={onOpenChat}
      />
    );
  }

  return (
    <ReportList
      ready={ready}
      version={version + tick}
      onNew={() => setMode({ name: "new" })}
      onOpen={(id) => setMode({ name: "detail", id })}
      onChanged={refresh}
    />
  );
}

// -------------------------------------------------------------------- List

function ReportList({
  ready,
  version,
  onNew,
  onOpen,
  onChanged,
}: {
  ready: boolean;
  version: number;
  onNew: () => void;
  onOpen: (id: string) => void;
  onChanged: () => void;
}) {
  const { data, error, loading } = useLoad(listReports, ready, version);
  const [actionError, setActionError] = useState("");

  async function handleDelete(report: ReportSummary) {
    if (
      !window.confirm(
        `Delete "${report.title}" and all of its versions? Your analyses and files are not deleted.`
      )
    )
      return;

    setActionError("");

    try {
      await deleteReport(report.id);
      onChanged();
    } catch (failure) {
      setActionError(messageOf(failure, "Could not delete the report."));
    }
  }

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <Heading
        kicker="OUTPUTS"
        title="Reports"
        text="Reports are built from your saved analyses, so opening one never re-runs the AI."
        action={
          <button className="primary-button" onClick={onNew}>
            ＋ New report
          </button>
        }
      />

      {(error || actionError) && (
        <div className="inline-error" role="alert">
          {actionError || error}
        </div>
      )}
      {loading && <p style={muted}>Loading reports…</p>}

      {data && (
        <div className="surface" style={{ padding: "6px 20px 14px" }}>
          {data.length === 0 ? (
            <Empty
              title="No reports yet"
              text="Choose one or more saved analyses and a template to create your first report."
              action={
                <button className="secondary-button" onClick={onNew}>
                  ＋ New report
                </button>
              }
            />
          ) : (
            data.map((report) => (
              <div className="dataset-row" key={report.id}>
                <div className="file-type-icon">RPT</div>
                <div className="dataset-info">
                  <strong>{report.title}</strong>
                  <small>
                    {templateLabel(report.report_type)} · {plural(report.analysis_count, "analysis")} ·{" "}
                    {plural(report.version_count, "version")} · updated {formatDate(report.updated_at)}
                    {report.project_name ? ` · ${report.project_name}` : ""}
                  </small>
                </div>
                <button className="secondary-button" onClick={() => onOpen(report.id)}>
                  Open
                </button>
                <button
                  className="secondary-button"
                  style={dangerButton}
                  onClick={() => handleDelete(report)}
                >
                  Delete
                </button>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

// -------------------------------------------------------------- New report

const optionCard = (selected: boolean): CSSProperties => ({
  textAlign: "left",
  display: "grid",
  gap: 4,
  padding: "12px 14px",
  borderRadius: 10,
  border: `1px solid ${selected ? "var(--focus-ring)" : "var(--border)"}`,
  background: selected ? "var(--row-hover)" : "var(--row-bg)",
  color: "var(--foreground)",
  cursor: "pointer",
});

function NewReport({
  ready,
  version,
  onCancel,
  onCreated,
}: {
  ready: boolean;
  version: number;
  onCancel: () => void;
  onCreated: (id: string) => void;
}) {
  const analyses = useLoad(listAnalysisOptions, ready, version);

  const [title, setTitle] = useState(
    `Report — ${new Date().toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`
  );
  const [type, setType] = useState<ReportType>("technical");
  const [selected, setSelected] = useState<string[]>([]);
  const [sections, setSections] = useState<SectionId[]>(ALL_SECTIONS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const template = REPORT_TEMPLATES.find((item) => item.id === type);

  function toggle<T>(list: T[], value: T): T[] {
    return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();

    if (!title.trim() || !selected.length || busy) return;
    if (type === "custom" && !sections.length) {
      setError("Choose at least one section for a custom report.");
      return;
    }

    setBusy(true);
    setError("");

    try {
      // A report belongs to a project only when every chosen analysis is in that one project.
      const projects = new Set(
        (analyses.data ?? []).filter((item) => selected.includes(item.id)).map((item) => item.project_id)
      );
      const only = projects.size === 1 ? [...projects][0] : null;

      const id = await createReport({
        title,
        reportType: type,
        projectId: only,
        analysisIds: selected,
        sectionIds: type === "custom" ? sections : undefined,
      });

      onCreated(id);
    } catch (failure) {
      setError(messageOf(failure, "Could not create the report."));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} style={{ display: "grid", gap: 20 }}>
      <Heading
        kicker="OUTPUTS"
        title="New report"
        text="Pick the saved analyses to include and a template. The report is assembled from stored results."
        action={
          <button type="button" className="secondary-button" onClick={onCancel}>
            ← Back
          </button>
        }
      />

      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}

      <section className="surface" style={{ padding: 20, display: "grid", gap: 14 }}>
        <label style={{ display: "grid", gap: 6 }}>
          <span style={{ ...muted, fontSize: 10, letterSpacing: 1.2 }}>REPORT TITLE</span>
          <input
            style={inputStyle}
            value={title}
            maxLength={200}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>

        <div style={{ display: "grid", gap: 8 }}>
          <span style={{ ...muted, fontSize: 10, letterSpacing: 1.2 }}>TEMPLATE</span>
          <div
            role="radiogroup"
            aria-label="Report template"
            style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 10 }}
          >
            {REPORT_TEMPLATES.map((item) => (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={type === item.id}
                style={optionCard(type === item.id)}
                onClick={() => setType(item.id)}
              >
                <strong style={{ fontSize: 12 }}>{item.label}</strong>
                <small style={{ ...muted, fontSize: 11, lineHeight: 1.45 }}>{item.description}</small>
              </button>
            ))}
          </div>
        </div>

        {type === "custom" ? (
          <div style={{ display: "grid", gap: 8 }}>
            <span style={{ ...muted, fontSize: 10, letterSpacing: 1.2 }}>SECTIONS</span>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 18px" }}>
              {ALL_SECTIONS.map((id) => (
                <label key={id} style={{ display: "flex", gap: 7, alignItems: "center", fontSize: 12 }}>
                  <input
                    type="checkbox"
                    style={{ accentColor: "var(--focus-ring)" }}
                    checked={sections.includes(id)}
                    onChange={() => setSections((list) => toggle(list, id))}
                  />
                  {SECTION_LABELS[id]}
                </label>
              ))}
            </div>
          </div>
        ) : (
          template && (
            <p style={muted}>
              Includes: {template.sections.map((id) => SECTION_LABELS[id]).join(" · ")}
            </p>
          )
        )}
      </section>

      <section className="surface" style={{ padding: "16px 20px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, marginBottom: 6 }}>
          <strong style={{ fontSize: 13 }}>Source analyses</strong>
          <span style={muted}>{selected.length} selected</span>
        </div>

        {analyses.error && (
          <div className="inline-error" role="alert">
            {analyses.error}
          </div>
        )}
        {analyses.loading && <p style={muted}>Loading your analyses…</p>}

        {analyses.data &&
          (analyses.data.length === 0 ? (
            <Empty
              title="No saved analyses yet"
              text="Run an analysis in the AI Geologist first. Completed analyses appear here."
            />
          ) : (
            analyses.data.map((item) => (
              <label
                key={item.id}
                className="dataset-row"
                style={{ cursor: "pointer", alignItems: "center" }}
              >
                <input
                  type="checkbox"
                  style={{ accentColor: "var(--focus-ring)", width: 16, height: 16 }}
                  checked={selected.includes(item.id)}
                  onChange={() => setSelected((list) => toggle(list, item.id))}
                />
                <div className="dataset-info">
                  <strong>{item.title}</strong>
                  <small>
                    {formatDate(item.created_at)} · {plural(item.run_count, "question")}
                    {item.project_name ? ` · ${item.project_name}` : ""}
                    {item.file_names.length ? ` · ${item.file_names.join(", ")}` : ""}
                  </small>
                </div>
                <span className={`origin-chip ${item.statistical_count ? "origin-calculated" : "origin-recorded"}`}>
                  {item.statistical_count
                    ? `${plural(item.statistical_count, "stored result")}`
                    : "AI text only"}
                </span>
              </label>
            ))
          ))}
      </section>

      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
        <button type="button" className="secondary-button" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="submit"
          className="primary-button"
          disabled={busy || !title.trim() || !selected.length}
        >
          {busy ? "Building report…" : "Create report"}
        </button>
      </div>
    </form>
  );
}

// ------------------------------------------------------------------ Detail

function ReportDetailView({
  id,
  ready,
  version,
  onBack,
  onChanged,
  onDeleted,
  onOpenChat,
}: {
  id: string;
  ready: boolean;
  version: number;
  onBack: () => void;
  onChanged: () => void;
  onDeleted: () => void;
  onOpenChat: (id: string) => void;
}) {
  const { data, error, loading } = useLoad(() => getReportDetail(id), ready, version);
  const [selected, setSelected] = useState<number | null>(null);
  const [busy, setBusy] = useState<"" | "revise" | "narrative" | "restore">("");
  const [compareWith, setCompareWith] = useState<number | null>(null);
  const [exporting, setExporting] = useState<ExportFormat | "">("");
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");

  async function run(kind: "revise" | "narrative" | "restore", action: () => Promise<void>) {
    setBusy(kind);
    setNotice("");
    setActionError("");

    try {
      await action();
    } catch (failure) {
      setActionError(messageOf(failure, "That did not work. Please try again."));
    } finally {
      setBusy("");
    }
  }

  function handleRename() {
    if (!data) return;

    const next = window.prompt("Rename report", data.title)?.trim();

    if (!next || next === data.title) return;

    setActionError("");
    renameReport(data.id, next)
      .then(onChanged)
      .catch((failure) => setActionError(messageOf(failure, "Could not rename the report.")));
  }

  const current = data ? (data.versions.find((item) => item.version_number === selected) ?? data.versions[0]) : null;
  const other =
    data && compareWith !== null ? (data.versions.find((item) => item.version_number === compareWith) ?? null) : null;

  const diff: VersionDiff | null = useMemo(() => {
    if (!current || !other || other.id === current.id) return null;

    const [older, newer] =
      current.version_number < other.version_number ? [current, other] : [other, current];

    return compareVersions(older.content, newer.content, older.version_number, newer.version_number);
  }, [current, other]);

  async function handleExport(format: ExportFormat) {
    if (!data || !current || exporting) return;

    setExporting(format);
    setNotice("");
    setActionError("");

    try {
      const result = await exportReportVersion({
        reportId: data.id,
        title: data.title,
        version: current,
        format,
      });

      saveBlob(result.blob, result.filename);

      if (result.saveWarning) {
        setNotice(
          `Downloaded ${result.filename}, but a copy could not be kept with the report (${result.saveWarning}). Check that the updated supabase/schema.sql has been run.`
        );
      } else {
        setNotice(`Downloaded ${result.filename}.`);
        onChanged();
      }
    } catch (failure) {
      setActionError(messageOf(failure, "Could not create the file."));
    } finally {
      setExporting("");
    }
  }

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <Heading
        kicker="REPORT"
        title={data?.title ?? "Report"}
        text={
          data
            ? `${templateLabel(data.report_type)} · ${plural(data.sources.length, "analysis")}${data.project_name ? ` · ${data.project_name}` : ""} · created ${formatDate(data.created_at)}`
            : "Loading…"
        }
        action={
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
            <button className="secondary-button" onClick={onBack}>
              ← All reports
            </button>
            {data && (
              <>
                <button className="secondary-button" onClick={handleRename}>
                  Rename
                </button>
                <button
                  className="secondary-button"
                  disabled={busy !== ""}
                  onClick={() =>
                    run("revise", async () => {
                      const number = await generateReportVersion(id);
                      setSelected(null);
                      setNotice(`Version ${number} created from your current saved analyses. Earlier versions are kept.`);
                      onChanged();
                    })
                  }
                >
                  {busy === "revise" ? "Revising…" : "New version"}
                </button>
                <button
                  className="primary-button"
                  disabled={busy !== ""}
                  onClick={() =>
                    run("narrative", async () => {
                      const outcome = await generateReportNarrative(id);
                      setSelected(null);

                      const parts = [
                        `AI narrative added as version ${outcome.versionNumber}.`,
                        outcome.ungrounded.length
                          ? `${plural(outcome.ungrounded.length, "number")} in the AI text could not be matched to the calculated figures (${outcome.ungrounded.join(", ")}). See Validation.`
                          : outcome.numbersChecked
                            ? `All ${outcome.numbersChecked} figures quoted in it match the calculated statistics.`
                            : "",
                        outcome.missingHeadings.length
                          ? `The AI left out: ${outcome.missingHeadings.join(", ")}.`
                          : "",
                      ];

                      setNotice(parts.filter(Boolean).join(" "));
                      onChanged();
                    })
                  }
                >
                  {busy === "narrative" ? "Writing…" : "✦ Write AI narrative"}
                </button>
              </>
            )}
          </div>
        }
      />

      {(error || actionError) && (
        <div className="inline-error" role="alert">
          {actionError || error}
        </div>
      )}
      {notice && <div className="inline-success">{notice}</div>}
      {loading && <p style={muted}>Loading report…</p>}

      {data && current && (
        <>
          <section className="surface" style={{ padding: "14px 20px", display: "grid", gap: 14 }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "10px 18px", alignItems: "center" }}>
              <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12 }}>
                <span style={muted}>Version</span>
                <select
                  style={{ ...inputStyle, padding: "7px 10px" }}
                  value={current.version_number}
                  onChange={(event) => {
                    const number = Number(event.target.value);
                    setSelected(number);
                    if (compareWith === number) setCompareWith(null);
                  }}
                >
                  {data.versions.map((item) => (
                    <option key={item.id} value={item.version_number}>
                      v{item.version_number} — {formatDate(item.created_at)}
                      {item.content.narrative ? " — with AI narrative" : ""}
                      {item.content.restored_from ? ` — restored from v${item.content.restored_from}` : ""}
                    </option>
                  ))}
                </select>
              </label>

              {data.versions.length > 1 && (
                <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12 }}>
                  <span style={muted}>Compare with</span>
                  <select
                    style={{ ...inputStyle, padding: "7px 10px" }}
                    value={compareWith ?? ""}
                    onChange={(event) =>
                      setCompareWith(event.target.value ? Number(event.target.value) : null)
                    }
                  >
                    <option value="">No comparison</option>
                    {data.versions
                      .filter((item) => item.version_number !== current.version_number)
                      .map((item) => (
                        <option key={item.id} value={item.version_number}>
                          v{item.version_number} — {formatDate(item.created_at)}
                        </option>
                      ))}
                  </select>
                </label>
              )}

              {current.version_number !== data.versions[0].version_number && (
                <button
                  className="secondary-button"
                  disabled={busy !== ""}
                  title="Adds a new version with this content. Nothing is deleted."
                  onClick={() =>
                    run("restore", async () => {
                      const number = await restoreReportVersion(data.id, current.version_number);
                      setSelected(null);
                      setCompareWith(null);
                      setNotice(`Version ${current.version_number} restored as version ${number}. All versions are kept.`);
                      onChanged();
                    })
                  }
                >
                  {busy === "restore" ? "Restoring…" : `Restore v${current.version_number}`}
                </button>
              )}

              <span style={muted}>{plural(data.versions.length, "version")} kept</span>
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
              <span style={{ ...muted, fontSize: 10, letterSpacing: 1.2, marginRight: 4 }}>
                DOWNLOAD v{current.version_number}
              </span>
              {EXPORT_FORMATS.map((format) => {
                const stored = (current.exports ?? []).some((item) => item.format === format.id);

                return (
                  <button
                    key={format.id}
                    className="secondary-button"
                    disabled={exporting !== ""}
                    title={`${format.hint}${stored ? " · stored with this version" : ""}`}
                    onClick={() => handleExport(format.id)}
                  >
                    {exporting === format.id ? "Preparing…" : `↓ ${format.label}`}
                  </button>
                );
              })}
            </div>

            <div>
              <span style={{ ...muted, fontSize: 10, letterSpacing: 1.2 }}>SOURCE ANALYSES</span>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
                {data.sources.map((source) => (
                  <button
                    key={source.analysis_id}
                    className="secondary-button"
                    onClick={() => onOpenChat(source.analysis_id)}
                    title="Reopen this analysis in the AI Geologist"
                  >
                    {source.title} ↗
                  </button>
                ))}
              </div>
            </div>
          </section>

          {diff && <VersionCompare diff={diff} />}

          <ReportPreview content={current.content} versionNumber={current.version_number} />
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Compare

const MAX_DIFF_LINES = 60;

const statusLabel = {
  added: "new section",
  removed: "section removed",
  changed: "changed",
  unchanged: "unchanged",
} as const;

function VersionCompare({ diff }: { diff: VersionDiff }) {
  const changed = diff.sections.filter((section) => section.status !== "unchanged");

  return (
    <section className="surface" style={{ padding: "16px 20px", display: "grid", gap: 12 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
        <strong style={{ fontSize: 13 }}>
          Changes from v{diff.from} to v{diff.to}
        </strong>
        <span className="origin-chip diff-add">+{diff.addedLines} lines</span>
        <span className="origin-chip diff-del">−{diff.removedLines} lines</span>
        <span className="origin-chip origin-recorded">{plural(diff.changedSections, "section")} changed</span>
      </div>

      {(diff.sourcesAdded.length > 0 || diff.sourcesRemoved.length > 0) && (
        <div style={{ fontSize: 12, display: "grid", gap: 4 }}>
          {diff.sourcesAdded.length > 0 && <span>Source analyses added: {diff.sourcesAdded.join(", ")}</span>}
          {diff.sourcesRemoved.length > 0 && <span>Source analyses removed: {diff.sourcesRemoved.join(", ")}</span>}
        </div>
      )}

      {changed.length === 0 && (
        <p style={muted}>These two versions have identical content.</p>
      )}

      {changed.map((section) => (
        <details key={section.id} open={changed.length <= 3}>
          <summary style={{ cursor: "pointer", fontSize: 12, fontWeight: 600 }}>
            {section.heading} — {statusLabel[section.status]} (+{section.added.length} / −{section.removed.length})
          </summary>
          <div style={{ marginTop: 6 }}>
            {section.removed.slice(0, MAX_DIFF_LINES).map((line, index) => (
              <div key={`r${index}`} className="diff-line diff-del">
                − {line}
              </div>
            ))}
            {section.added.slice(0, MAX_DIFF_LINES).map((line, index) => (
              <div key={`a${index}`} className="diff-line diff-add">
                + {line}
              </div>
            ))}
            {Math.max(section.added.length, section.removed.length) > MAX_DIFF_LINES && (
              <p style={{ ...muted, marginTop: 4 }}>Only the first {MAX_DIFF_LINES} changed lines are shown.</p>
            )}
          </div>
        </details>
      ))}
    </section>
  );
}

// ----------------------------------------------------------------- Preview

function Block({ block }: { block: ReportBlock }) {
  switch (block.kind) {
    case "paragraph":
      return (
        <p>
          {renderInline(block.text)}
          <OriginChip origin={block.origin} />
        </p>
      );

    case "bullets":
      return (
        <>
          <ul>
            {block.items.map((item, index) => (
              <li key={index}>{renderInline(item)}</li>
            ))}
          </ul>
          {block.origin && (
            <p style={{ marginTop: -4 }}>
              <OriginChip origin={block.origin} />
            </p>
          )}
        </>
      );

    case "table":
      return (
        <>
          {block.caption && (
            <p style={{ marginBottom: 6, fontSize: 12 }}>
              <strong>{block.caption}</strong>
              <OriginChip origin={block.origin} />
            </p>
          )}
          <div className="report-table-wrap">
            <table className="report-table">
              <thead>
                <tr>
                  {block.columns.map((column) => (
                    <th key={column}>{column}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, index) => (
                  <tr key={index}>
                    {block.columns.map((column, cell) => (
                      <td key={column}>{row[cell] || "—"}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!block.caption && (
            <p style={{ marginTop: 6 }}>
              <OriginChip origin={block.origin} />
            </p>
          )}
        </>
      );

    case "narrative":
      return (
        <div className="report-narrative">
          {block.heading && <h3>{block.heading}</h3>}
          <p style={{ fontSize: 11 }}>
            <OriginChip origin="ai" />
            {block.model && <span style={{ marginLeft: 8, color: "var(--muted)" }}>{block.model}</span>}
            {block.excerpt && <span style={{ marginLeft: 8, color: "var(--muted)" }}>· excerpt</span>}
          </p>
          {renderMarkdownBlocks(block.text)}
        </div>
      );

    case "checks":
      return (
        <div style={{ display: "grid", gap: 10 }}>
          {block.items.map((item) => (
            <div key={item.check} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
              <span className={`check-mark check-${item.status}`} aria-hidden="true">
                {item.status === "pass" ? "✓" : item.status === "warn" ? "!" : "i"}
              </span>
              <div>
                <strong style={{ fontSize: 13 }}>{item.check}</strong>
                <p style={{ margin: "2px 0 0", fontSize: 12 }}>{item.detail}</p>
              </div>
            </div>
          ))}
        </div>
      );
  }
}

function ReportPreview({
  content,
  versionNumber,
}: {
  content: ReportContent;
  versionNumber: number;
}) {
  return (
    <article className="surface" style={{ padding: "26px 28px" }}>
      <header style={{ marginBottom: 18 }}>
        <div className="section-kicker">{content.template_label}</div>
        <h2 style={{ fontSize: 24, margin: "6px 0 6px" }}>{content.title}</h2>
        <p style={muted}>
          Version {versionNumber} · generated {formatDate(content.generated_at)}
          {content.project ? ` · ${content.project}` : ""}
          {content.narrative?.model ? ` · AI narrative by ${content.narrative.model}` : ""}
        </p>
      </header>

      <div className="report-body">
        {content.sections.map((section) => (
          <section key={section.id} style={{ marginBottom: 26 }}>
            <h2>{section.heading}</h2>
            {section.blocks.map((block, index) => (
              <Block key={index} block={block} />
            ))}
          </section>
        ))}
      </div>

      <div className="report-disclaimer">
        Calculated figures come from your uploaded files. AI-written text has not been verified. Review both against
        your original geological records before relying on them.
      </div>
    </article>
  );
}
