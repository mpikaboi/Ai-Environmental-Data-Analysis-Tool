"use client";

import { useState } from "react";
import type { ProjectTask } from "../../lib/db";
import {
  approveChatSummary,
  assignChatToTask,
  draftChatSummary,
  generateProjectReport,
  latestProjectReport,
  latestTaskReports,
  listProjectChats,
  saveChatSummary,
  type ChatItem,
  type RollupReport,
  type SummaryStatus,
} from "../../lib/rollups";
import { renderMarkdownBlocks } from "./Markdown";
import { PeriodReports } from "./PeriodReports";
import { formatDate, inputStyle, messageOf, muted, useLoad } from "./viewKit";

/**
 * Chats by task, with the summary review, plus the project report.
 * Used inside an opened project. Ticking a task is done in the task list
 * (it calls clearTask in lib/rollups.ts), not here.
 */

const labelStyle = { color: "var(--muted)", fontSize: 9, letterSpacing: 1.3 } as const;

const STATUS_LABEL: Record<SummaryStatus, string> = {
  missing: "No summary",
  draft: "Draft, needs your approval",
  approved: "Approved",
  outdated: "Chat changed, update the summary",
};

function Report({ report }: { report: RollupReport }) {
  return (
    <div
      className="surface"
      style={{ padding: "4px 16px 12px", fontSize: 12, lineHeight: 1.6, marginTop: 8 }}
    >
      <small style={muted}>
        Written {formatDate(report.created_at)}
        {report.model ? ` · ${report.model}` : ""} · AI-written from the summaries above, please review
      </small>
      {renderMarkdownBlocks(report.body)}
    </div>
  );
}

function ChatLine({
  chat,
  tasks,
  busy,
  run,
}: {
  chat: ChatItem;
  tasks: ProjectTask[];
  busy: boolean;
  run: (id: string, action: () => Promise<unknown>, fallback: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");

  return (
    <div style={{ marginTop: 10, padding: "10px 12px", borderRadius: 8, border: "1px solid var(--border)" }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <strong style={{ fontSize: 12, flex: 1, minWidth: 140, overflowWrap: "anywhere" }}>✳ {chat.title}</strong>
        <small style={muted}>{STATUS_LABEL[chat.status]}</small>

        <select
          aria-label={`Task for "${chat.title}"`}
          value={chat.task_id ?? ""}
          disabled={busy}
          onChange={(event) =>
            run(chat.id, () => assignChatToTask(chat.id, event.target.value || null), "Could not change the task.")
          }
          style={{ ...inputStyle, padding: "6px 8px", fontSize: 11 }}
        >
          <option value="">No task</option>
          {tasks.map((task) => (
            <option key={task.id} value={task.id}>
              {task.title}
            </option>
          ))}
        </select>
      </div>

      {chat.summary && !editing && (
        <p style={{ margin: "8px 0 0", fontSize: 12, lineHeight: 1.55, whiteSpace: "pre-wrap" }}>{chat.summary}</p>
      )}

      {editing && (
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={5}
          aria-label="Chat summary"
          style={{ ...inputStyle, width: "100%", marginTop: 8, resize: "vertical" }}
        />
      )}

      <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
        {editing ? (
          <>
            <button
              className="secondary-button"
              disabled={busy || !text.trim()}
              onClick={() =>
                run(chat.id, () => saveChatSummary(chat.id, text), "Could not save the summary.").then(() =>
                  setEditing(false)
                )
              }
            >
              Save
            </button>
            <button className="secondary-button" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </>
        ) : (
          <>
            <button
              className="secondary-button"
              disabled={busy}
              onClick={() => run(chat.id, () => draftChatSummary(chat.id), "Could not write the summary.")}
            >
              {busy ? "Working…" : chat.summary ? "Redraft with AI" : "Draft summary with AI"}
            </button>

            {chat.summary && (
              <button
                className="secondary-button"
                disabled={busy}
                onClick={() => {
                  setText(chat.summary ?? "");
                  setEditing(true);
                }}
              >
                Edit
              </button>
            )}

            {chat.summary && chat.status !== "outdated" && (
              <button
                className="secondary-button"
                disabled={busy}
                onClick={() =>
                  run(
                    chat.id,
                    () => approveChatSummary(chat.id, chat.status !== "approved"),
                    "Could not update the approval."
                  )
                }
              >
                {chat.status === "approved" ? "Remove approval" : "Approve summary"}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function ReportHierarchy({
  projectId,
  tasks,
  ready,
  version,
  onChanged,
}: {
  projectId: string;
  tasks: ProjectTask[];
  ready: boolean;
  version: number;
  onChanged: () => void;
}) {
  const [refresh, setRefresh] = useState(0);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [openReport, setOpenReport] = useState<string | null>(null);

  const key = version + refresh;
  const chats = useLoad(() => listProjectChats(projectId), ready, key);
  const taskReports = useLoad(() => latestTaskReports(projectId), ready, key);
  const projectReport = useLoad(() => latestProjectReport(projectId), ready, key);

  async function run(id: string, action: () => Promise<unknown>, fallback: string) {
    setBusyId(id);
    setError("");

    try {
      await action();
      setRefresh((value) => value + 1);
      onChanged();
    } catch (failure) {
      setError(messageOf(failure, fallback));
    } finally {
      setBusyId("");
    }
  }

  const allChats = chats.data ?? [];
  const unassigned = allChats.filter((chat) => !chat.task_id);
  const cleared = tasks.filter((task) => task.done && taskReports.data?.[task.id]);

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <span style={labelStyle}>CHAT SUMMARIES AND REPORTS</span>
      <p style={{ ...muted, fontSize: 11, marginTop: -8 }}>
        Put each chat in a task, then review and approve its summary. When every summary in a task is approved,
        tick the task to write its sub report.
      </p>

      {(error || chats.error) && (
        <div className="inline-error" role="alert">
          {error || chats.error}
        </div>
      )}

      {tasks.map((task) => {
        const taskChats = allChats.filter((chat) => chat.task_id === task.id);
        const report = taskReports.data?.[task.id];

        return (
          <div key={task.id}>
            <strong style={{ fontSize: 12 }}>
              {task.done ? "✓ " : ""}
              {task.title}
            </strong>

            {taskChats.length === 0 && (
              <p style={{ ...muted, fontSize: 11, marginTop: 6 }}>No chats in this task yet.</p>
            )}

            {taskChats.map((chat) => (
              <ChatLine key={chat.id} chat={chat} tasks={tasks} busy={busyId === chat.id} run={run} />
            ))}

            {task.done && report && (
              <>
                <button
                  className="secondary-button"
                  style={{ marginTop: 10 }}
                  onClick={() => setOpenReport(openReport === task.id ? null : task.id)}
                >
                  {openReport === task.id ? "Hide sub report ▴" : "View sub report ▾"}
                </button>
                {openReport === task.id && <Report report={report} />}
              </>
            )}
          </div>
        );
      })}

      {unassigned.length > 0 && (
        <div>
          <strong style={{ fontSize: 12 }}>Chats not in a task</strong>
          {unassigned.map((chat) => (
            <ChatLine key={chat.id} chat={chat} tasks={tasks} busy={busyId === chat.id} run={run} />
          ))}
        </div>
      )}

      <div>
        <strong style={{ fontSize: 12 }}>Project report</strong>
        <p style={{ ...muted, fontSize: 11, margin: "4px 0 8px" }}>
          Consolidates the sub reports of all cleared tasks ({cleared.length} so far).
        </p>

        <button
          className="primary-button"
          disabled={busyId === "project" || cleared.length === 0}
          onClick={() => run("project", () => generateProjectReport(projectId), "Could not write the project report.")}
        >
          {busyId === "project" ? "Writing…" : projectReport.data ? "Regenerate project report" : "Generate project report"}
        </button>

        {projectReport.data && <Report report={projectReport.data} />}
      </div>

      <PeriodReports projectId={projectId} tasks={tasks} ready={ready} version={version} />
    </div>
  );
}
