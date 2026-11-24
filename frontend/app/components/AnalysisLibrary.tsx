"use client";

// Phase 3: reopen previously completed analyses and read their stored results.
// Everything shown here comes from the database. Nothing is re-run through the AI.

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import {
  deleteConversation,
  getAnalysisDetail,
  listAnalyses,
  type AnalysisDetail,
  type AnalysisSummary,
} from "../../lib/db";
import { readFinding, readInterpretation, readStatistics } from "../../lib/reports";
import { FindingView, OriginBadge, RichText, StatTable } from "./ResultBlocks";
import {
  dangerButton,
  Empty,
  formatBytes,
  formatDate,
  Heading,
  inputStyle,
  messageOf,
  muted,
  useLoad,
} from "./shared";

type Props = {
  ready: boolean;
  version: number;
  /** Open this analysis straight away (used when arriving from a report). */
  initialId: string | null;
  onInitialConsumed: () => void;
  onOpenChat: (id: string) => void;
  onUseInReport: (id: string) => void;
  onChanged: () => void;
};

function Panel({
  title,
  badge,
  hint,
  children,
}: {
  title: string;
  badge?: ReactNode;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="surface" style={{ padding: "18px 20px", display: "grid", gap: 14 }}>
      <div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <h2 style={{ margin: 0, fontSize: 14 }}>{title}</h2>
          {badge}
        </div>
        {hint && <p style={{ ...muted, fontSize: 11, marginTop: 5 }}>{hint}</p>}
      </div>
      {children}
    </section>
  );
}

// ------------------------------------------------------------------ detail

function AnalysisDetailView({
  analysisId,
  onBack,
  onOpenChat,
  onUseInReport,
}: {
  analysisId: string;
  onBack: () => void;
  onOpenChat: (id: string) => void;
  onUseInReport: (id: string) => void;
}) {
  // Mounted with key={analysisId}, so this loads once per analysis.
  const { data, error, loading } = useLoad<AnalysisDetail>(() => getAnalysisDetail(analysisId), true, 0);

  return (
    <div style={{ display: "grid", gap: 18 }}>
      <button className="secondary-button" onClick={onBack} style={{ justifySelf: "start" }}>
        ← All analyses
      </button>

      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}
      {loading && <p style={muted}>Opening analysis…</p>}

      {data && <DetailBody detail={data} onOpenChat={onOpenChat} onUseInReport={onUseInReport} />}
    </div>
  );
}

function DetailBody({
  detail,
  onOpenChat,
  onUseInReport,
}: {
  detail: AnalysisDetail;
  onOpenChat: (id: string) => void;
  onUseInReport: (id: string) => void;
}) {
  const statistics = detail.results.flatMap((result) => {
    if (result.result_type !== "statistical") return [];
    const data = readStatistics(result.result_data);
    return data ? [{ id: result.id, data }] : [];
  });

  const findings = detail.results.flatMap((result) => {
    if (result.result_type !== "finding") return [];
    const data = readFinding(result.result_data);
    return data ? [{ id: result.id, data }] : [];
  });

  const interpretations = detail.results.flatMap((result) => {
    if (result.result_type !== "interpretation") return [];
    const data = readInterpretation(result.result_data);
    return data ? [{ id: result.id, created_at: result.created_at, data }] : [];
  });

  const unreadable = detail.results.length - statistics.length - findings.length - interpretations.length;
  const hasStored = detail.results.length > 0;

  return (
    <>
      <Heading
        kicker="SAVED ANALYSIS"
        title={detail.title}
        text={`${detail.project_name ?? "No project"} · started ${formatDate(detail.created_at)} · updated ${formatDate(
          detail.updated_at
        )}`}
        action={
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="secondary-button" onClick={() => onUseInReport(detail.id)}>
              Use in a report
            </button>
            <button className="primary-button" onClick={() => onOpenChat(detail.id)}>
              Open chat ↗
            </button>
          </div>
        }
      />

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
          gap: 12,
        }}
      >
        {[
          { label: "QUESTIONS", value: detail.runs.length },
          { label: "DATASETS", value: detail.files.length },
          { label: "CALCULATED TABLES", value: statistics.length },
          { label: "FINDINGS", value: findings.length },
          { label: "AI INTERPRETATIONS", value: interpretations.length },
        ].map((item) => (
          <div className="surface" key={item.label} style={{ padding: "14px 16px" }}>
            <span style={{ color: "var(--muted)", fontSize: 9, letterSpacing: 1.3 }}>{item.label}</span>
            <div style={{ fontSize: 24, fontWeight: 700, marginTop: 6 }}>{item.value}</div>
          </div>
        ))}
      </div>

      {unreadable > 0 && (
        <div className="inline-error" role="alert">
          {unreadable} stored result{unreadable === 1 ? "" : "s"} could not be displayed because the stored data was not in
          the expected format.
        </div>
      )}

      <Panel title="Source datasets" hint="The original files this analysis was run on, kept exactly as uploaded.">
        {detail.files.length === 0 ? (
          <p style={muted}>No source file is linked to this analysis.</p>
        ) : (
          detail.files.map((file) => (
            <div className="dataset-row" key={file.id}>
              <div className="file-type-icon">
                {file.file_type.replace(".", "").slice(0, 4).toUpperCase() || "FILE"}
              </div>
              <div className="dataset-info">
                <strong>{file.name}</strong>
                <small>
                  {formatBytes(file.size_bytes)} · added {formatDate(file.created_at)}
                </small>
              </div>
            </div>
          ))
        )}
      </Panel>

      {!hasStored && (
        <Panel
          title="Written answers"
          hint="This analysis was saved before structured results were recorded, so only its written answers exist. It can still be used in a report."
        >
          {detail.runs.length === 0 ? (
            <p style={muted}>This analysis has no saved answers.</p>
          ) : (
            detail.runs.map((run) => (
              <div key={run.id} style={{ display: "grid", gap: 6 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <OriginBadge origin="ai_interpretation" />
                  <small style={{ ...muted, fontSize: 10 }}>
                    {formatDate(run.created_at)}
                    {run.model ? ` · ${run.model}` : ""}
                  </small>
                </div>
                <small style={{ ...muted, fontSize: 11 }}>
                  Question: <em>{run.prompt}</em>
                </small>
                <RichText content={run.result} />
              </div>
            ))
          )}
        </Panel>
      )}

      {statistics.length > 0 && (
        <Panel
          title="Calculated statistics"
          badge={<OriginBadge origin="calculated" />}
          hint="Measured from the data with pandas when the analysis ran. These numbers are not written by the AI."
        >
          {statistics.map((item) => (
            <StatTable key={item.id} stats={item.data} />
          ))}
        </Panel>
      )}

      {findings.length > 0 && (
        <Panel title="Findings" badge={<OriginBadge origin="recorded" />}>
          {findings.map((item) => (
            <div
              key={item.id}
              style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "12px 14px", background: "var(--row-bg)" }}
            >
              <FindingView finding={item.data} />
            </div>
          ))}
        </Panel>
      )}

      {interpretations.length > 0 && (
        <Panel
          title="AI interpretations"
          badge={<OriginBadge origin="ai_interpretation" />}
          hint="Written by the AI model from the supplied data. Verify important conclusions against the original records."
        >
          {interpretations.map((item) => (
            <div key={item.id} style={{ display: "grid", gap: 6 }}>
              <small style={{ ...muted, fontSize: 10 }}>
                {formatDate(item.created_at)}
                {item.data.model ? ` · ${item.data.model}` : ""}
              </small>
              {item.data.question && (
                <small style={{ ...muted, fontSize: 11 }}>
                  Question: <em>{item.data.question}</em>
                </small>
              )}
              <RichText content={item.data.narrative} />
            </div>
          ))}
        </Panel>
      )}
    </>
  );
}

// -------------------------------------------------------------------- list

export function AnalysisLibraryView({
  ready,
  version,
  initialId,
  onInitialConsumed,
  onOpenChat,
  onUseInReport,
  onChanged,
}: Props) {
  const { data, error, loading } = useLoad(listAnalyses, ready, version);

  const [selectedId, setSelectedId] = useState<string | null>(initialId);
  const [query, setQuery] = useState("");
  const [projectFilter, setProjectFilter] = useState("all");
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    if (initialId) onInitialConsumed();
    // Runs once on arrival; the parent clears initialId so a later visit starts at the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (selectedId) {
    return (
      <AnalysisDetailView
        key={selectedId}
        analysisId={selectedId}
        onBack={() => setSelectedId(null)}
        onOpenChat={onOpenChat}
        onUseInReport={onUseInReport}
      />
    );
  }

  const projects = Array.from(
    new Map(
      (data ?? [])
        .filter((item): item is AnalysisSummary & { project_id: string } => item.project_id !== null)
        .map((item) => [item.project_id, item.project_name ?? "Untitled project"] as const)
    )
  );

  const needle = query.trim().toLowerCase();

  const visible = (data ?? []).filter((item) => {
    if (projectFilter === "none" && item.project_id !== null) return false;
    if (projectFilter !== "all" && projectFilter !== "none" && item.project_id !== projectFilter) return false;
    return !needle || item.title.toLowerCase().includes(needle);
  });

  async function handleDelete(item: AnalysisSummary) {
    if (
      !window.confirm(
        `Delete the analysis "${item.title}" and its stored results? Your uploaded files stay in My Files.`
      )
    ) {
      return;
    }

    setActionError("");

    try {
      await deleteConversation(item.id);
      onChanged();
    } catch (failure) {
      setActionError(messageOf(failure, "Could not delete the analysis."));
    }
  }

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <Heading
        kicker="INTELLIGENCE"
        title="Saved Analyses"
        text="Reopen any completed analysis and read its stored results, without running the AI again."
      />

      {(error || actionError) && (
        <div className="inline-error" role="alert">
          {actionError || error}
        </div>
      )}
      {loading && <p style={muted}>Loading analyses…</p>}

      {data && (
        <>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <input
              style={{ ...inputStyle, flex: "2 1 240px" }}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search analyses by title"
              aria-label="Search analyses"
            />
            <select
              style={{ ...inputStyle, flex: "1 1 180px" }}
              value={projectFilter}
              onChange={(event) => setProjectFilter(event.target.value)}
              aria-label="Filter by project"
            >
              <option value="all">All projects</option>
              <option value="none">No project</option>
              {projects.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          <div className="surface" style={{ padding: "6px 20px 14px" }}>
            {data.length === 0 ? (
              <Empty
                title="No analyses yet"
                text="Ask the AI Geologist a question about a dataset. Every completed analysis is saved here."
              />
            ) : visible.length === 0 ? (
              <Empty title="No matches" text="No saved analysis matches that search or project." />
            ) : (
              visible.map((item) => (
                <div className="dataset-row" key={item.id}>
                  <div className="file-type-icon">✳</div>

                  <div className="dataset-info">
                    <strong>{item.title}</strong>
                    <small>
                      {item.run_count} question{item.run_count === 1 ? "" : "s"} · {item.result_count} stored result
                      {item.result_count === 1 ? "" : "s"} · {item.file_count} file{item.file_count === 1 ? "" : "s"} ·{" "}
                      {item.project_name ?? "No project"} · updated {formatDate(item.updated_at)}
                      {item.report_count > 0
                        ? ` · used in ${item.report_count} report${item.report_count === 1 ? "" : "s"}`
                        : ""}
                      {item.result_count === 0 ? " · written answers only" : ""}
                    </small>
                  </div>

                  <button className="secondary-button" onClick={() => setSelectedId(item.id)}>
                    View results
                  </button>
                  <button className="secondary-button" onClick={() => onOpenChat(item.id)}>
                    Open chat
                  </button>
                  <button className="secondary-button" style={dangerButton} onClick={() => handleDelete(item)}>
                    Delete
                  </button>
                </div>
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
}
