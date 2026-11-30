"use client";

import { useState } from "react";
import type { ProjectTask } from "../../lib/db";
import {
  PERIODS,
  generatePeriodReport,
  listPeriodReports,
  periodRange,
  type PeriodKind,
  type PeriodLevel,
} from "../../lib/rollups";
import { renderMarkdownBlocks } from "./Markdown";
import { formatDate, inputStyle, messageOf, muted, useLoad } from "./viewKit";

/** Daily, weekly, monthly, quarterly and annual reports for a project's chats, one task, or the whole project. */

const LEVELS: { id: PeriodLevel; label: string }[] = [
  { id: "chat", label: "Chats" },
  { id: "task", label: "One task" },
  { id: "project", label: "Whole project" },
];

const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};

export function PeriodReports({
  projectId,
  tasks,
  ready,
  version,
}: {
  projectId: string;
  tasks: ProjectTask[];
  ready: boolean;
  version: number;
}) {
  const [level, setLevel] = useState<PeriodLevel>("project");
  const [taskId, setTaskId] = useState("");
  const [period, setPeriod] = useState<PeriodKind>("weekly");
  const [day, setDay] = useState(today());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);

  const reports = useLoad(() => listPeriodReports(projectId), ready, version + refresh);
  const range = day ? periodRange(period, day) : null;

  async function generate() {
    setBusy(true);
    setError("");

    try {
      await generatePeriodReport({ projectId, level, taskId: taskId || undefined, period, day });
      setRefresh((value) => value + 1);
    } catch (failure) {
      setError(messageOf(failure, "Could not write the report."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: "grid", gap: 10 }}>
      <strong style={{ fontSize: 12 }}>Period reports</strong>
      <p style={{ ...muted, fontSize: 11, marginTop: -6 }}>
        Report on the work done in a day, week, month, quarter or year.
      </p>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <select aria-label="Report on" value={level} onChange={(e) => setLevel(e.target.value as PeriodLevel)} style={inputStyle}>
          {LEVELS.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>

        {level === "task" && (
          <select aria-label="Task" value={taskId} onChange={(e) => setTaskId(e.target.value)} style={inputStyle}>
            <option value="">Choose a task…</option>
            {tasks.map((task) => (
              <option key={task.id} value={task.id}>
                {task.title}
              </option>
            ))}
          </select>
        )}

        <select aria-label="Period" value={period} onChange={(e) => setPeriod(e.target.value as PeriodKind)} style={inputStyle}>
          {PERIODS.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>

        <input aria-label="Any day in the period" type="date" value={day} onChange={(e) => setDay(e.target.value)} style={inputStyle} />

        <button
          className="primary-button"
          disabled={busy || !day || (level === "task" && !taskId)}
          onClick={generate}
        >
          {busy ? "Writing…" : "Generate"}
        </button>
      </div>

      {range && (
        <small style={muted}>
          Covers {range.start === range.end ? range.start : `${range.start} to ${range.end}`}
        </small>
      )}

      {(error || reports.error) && (
        <div className="inline-error" role="alert">
          {error || reports.error}
        </div>
      )}

      {(reports.data ?? []).map((report) => (
        <div key={report.id}>
          <button
            className="secondary-button"
            style={{ width: "100%", textAlign: "left" }}
            aria-expanded={openId === report.id}
            onClick={() => setOpenId(openId === report.id ? null : report.id)}
          >
            {PERIODS.find((item) => item.id === report.period)?.label} · {report.level} · {report.title}
          </button>

          {openId === report.id && (
            <div className="surface" style={{ padding: "4px 16px 12px", fontSize: 12, lineHeight: 1.6, marginTop: 8 }}>
              <small style={muted}>
                Written {formatDate(report.created_at)}
                {report.model ? ` · ${report.model}` : ""} · AI-written from the summaries, please review
              </small>
              {renderMarkdownBlocks(report.body)}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
