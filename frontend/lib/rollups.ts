import { API_URL } from "./config";
import { authFetch, formatApiError } from "./authFetch";
import { getSupabase } from "./supabase";

/**
 * Report hierarchy:  chat summary  ->  task sub report  ->  project report.
 *
 * - A chat (an `analyses` row) belongs to at most one task and holds its own summary.
 * - A task can only be cleared once every chat in it has an approved, up-to-date summary.
 *   Clearing writes the task sub report from those summaries.
 * - A project report consolidates the latest sub report of each cleared task.
 *
 * Summaries and reports are written by the existing /reports/narrative endpoint,
 * which only uses the facts we send it and checks the numbers it writes.
 * Sub reports and project reports live in `rollup_reports` (newest row = current).
 *
 * Period reports (daily to annual) use the same table and the same writer. They cover the chats,
 * tasks or project that had activity inside a date window; see "period reports" at the bottom.
 */

// ------------------------------------------------------------------- types

export type SummaryStatus = "missing" | "draft" | "approved" | "outdated";

export type ChatItem = {
  id: string;
  title: string;
  task_id: string | null;
  summary: string | null;
  status: SummaryStatus;
};

export type RollupReport = {
  id: string;
  project_id: string;
  task_id: string | null;
  level: "chat" | "task" | "project";
  title: string;
  body: string;
  model: string | null;
  source_ids: string[];
  created_at: string;
  period: Period;
  period_start: string | null;
  period_end: string | null;
};

export type Period = "on_completion" | "daily" | "weekly" | "monthly" | "quarterly" | "annual";

type Written = { text: string; model: string | null; ungrounded: string[] };

function fail(error: { message: string }): never {
  throw new Error(error.message);
}

// ---------------------------------------------------------------- AI writer

/** Asks the backend to write the given sections using only the facts supplied. */
async function writeSections(input: {
  title: string;
  label: string;
  headings: string[];
  facts: string;
  interpretation?: string;
}): Promise<Written> {
  let response: Response;

  try {
    response = await authFetch(`${API_URL}/reports/narrative`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: input.title.slice(0, 200),
        template: input.label,
        headings: input.headings,
        facts: input.facts.slice(0, 38000),
        interpretation: (input.interpretation ?? "").slice(0, 19000),
      }),
    });
  } catch {
    throw new Error("Could not reach the analysis backend. Check that it is running.");
  }

  const body = (await response.json().catch(() => null)) as {
    detail?: unknown;
    sections?: { heading: string; text: string }[];
    grounding?: { ungrounded: string[] };
    model?: string;
  } | null;

  if (!response.ok || !body?.sections) {
    throw new Error(formatApiError(body?.detail, "The AI could not write this. Please try again."));
  }

  return {
    text: body.sections
      .filter((section) => section.text)
      .map((section) => `## ${section.heading}\n${section.text}`)
      .join("\n\n"),
    model: body.model ?? null,
    ungrounded: body.grounding?.ungrounded ?? [],
  };
}

// -------------------------------------------------------------------- chats

function statusOf(chat: {
  summary: string | null;
  summary_updated_at: string | null;
  summary_approved_at: string | null;
  analysis_runs: { created_at: string }[];
}): SummaryStatus {
  if (!chat.summary) return "missing";

  const lastQuestion = chat.analysis_runs.reduce((latest, run) => (run.created_at > latest ? run.created_at : latest), "");

  // New questions were asked after the summary was written.
  if (chat.summary_updated_at && lastQuestion > chat.summary_updated_at) return "outdated";

  return chat.summary_approved_at ? "approved" : "draft";
}

export async function listProjectChats(projectId: string): Promise<ChatItem[]> {
  const { data, error } = await getSupabase()
    .from("analyses")
    .select("id,title,task_id,summary,summary_updated_at,summary_approved_at,analysis_runs(created_at)")
    .eq("project_id", projectId)
    .order("created_at", { ascending: true });

  if (error) fail(error);

  return (data ?? []).map((row) => ({
    id: row.id as string,
    title: row.title as string,
    task_id: row.task_id as string | null,
    summary: row.summary as string | null,
    status: statusOf(row as Parameters<typeof statusOf>[0]),
  }));
}

export async function assignChatToTask(chatId: string, taskId: string | null) {
  const { error } = await getSupabase().from("analyses").update({ task_id: taskId }).eq("id", chatId);
  if (error) fail(error);
}

/** The AI writes a short summary of the chat. It is saved as a draft for the user to review. */
export async function draftChatSummary(chatId: string): Promise<{ ungrounded: string[] }> {
  const supabase = getSupabase();

  const [chat, runs, results] = await Promise.all([
    supabase.from("analyses").select("title").eq("id", chatId).single(),
    supabase.from("analysis_runs").select("prompt,result").eq("analysis_id", chatId).order("created_at"),
    supabase
      .from("analysis_results")
      .select("result_type,result_data")
      .eq("analysis_id", chatId)
      .in("result_type", ["statistical", "finding"]),
  ]);

  if (chat.error || !chat.data) fail(chat.error ?? { message: "Chat not found." });
  if (runs.error) fail(runs.error);
  if (results.error) fail(results.error);

  if (!runs.data?.length) throw new Error("This chat has no questions yet, so there is nothing to summarise.");

  const facts = [
    `Chat: ${chat.data.title}`,
    "Questions asked:",
    ...runs.data.map((run) => `- ${run.prompt}`),
    "",
    "Calculated statistics and recorded findings:",
    ...(results.data ?? []).map((row) => `${row.result_type}: ${JSON.stringify(row.result_data)}`),
  ].join("\n");

  const written = await writeSections({
    title: chat.data.title,
    label: "Chat summary",
    headings: ["Summary"],
    facts,
    interpretation: runs.data.map((run) => run.result).join("\n\n"),
  });

  await saveChatSummary(chatId, written.text.replace(/^## Summary\s*/i, ""));

  return { ungrounded: written.ungrounded };
}

/** Saving (or editing) a summary makes it a draft again until the user approves it. */
export async function saveChatSummary(chatId: string, text: string) {
  const { error } = await getSupabase()
    .from("analyses")
    .update({
      summary: text.trim() || null,
      summary_updated_at: new Date().toISOString(),
      summary_approved_at: null,
    })
    .eq("id", chatId);

  if (error) fail(error);
}

export async function approveChatSummary(chatId: string, approved: boolean) {
  const { error } = await getSupabase()
    .from("analyses")
    .update({ summary_approved_at: approved ? new Date().toISOString() : null })
    .eq("id", chatId);

  if (error) fail(error);
}

// -------------------------------------------------------------------- tasks

/** Newest report of each task in the project, keyed by task id. */
export async function latestTaskReports(projectId: string): Promise<Record<string, RollupReport>> {
  const { data, error } = await getSupabase()
    .from("rollup_reports")
    .select("*")
    .eq("project_id", projectId)
    .eq("level", "task")
    .eq("period", "on_completion")
    .order("created_at", { ascending: false });

  if (error) fail(error);

  const latest: Record<string, RollupReport> = {};

  for (const row of (data ?? []) as RollupReport[]) {
    if (row.task_id && !latest[row.task_id]) latest[row.task_id] = row;
  }

  return latest;
}

/**
 * Clears (ticks) a task. Every chat in it must have an approved, up-to-date summary.
 * The sub report is written first, so a failed AI call leaves the task open.
 */
export async function clearTask(taskId: string): Promise<void> {
  const supabase = getSupabase();

  const task = await supabase.from("tasks").select("title,project_id").eq("id", taskId).single();
  if (task.error || !task.data) fail(task.error ?? { message: "Task not found." });

  const chats = await supabase
    .from("analyses")
    .select("id,title,summary,summary_updated_at,summary_approved_at,analysis_runs(created_at)")
    .eq("task_id", taskId)
    .order("created_at", { ascending: true });

  if (chats.error) fail(chats.error);

  const rows = chats.data ?? [];

  if (!rows.length) throw new Error("Add at least one chat to this task before clearing it.");

  const notReady = rows.filter((row) => statusOf(row as Parameters<typeof statusOf>[0]) !== "approved");

  if (notReady.length) {
    throw new Error(
      `Approve the summary of ${notReady.length === 1 ? "this chat" : "these chats"} first: ${notReady
        .map((row) => row.title)
        .join(", ")}.`
    );
  }

  const written = await writeSections({
    title: task.data.title,
    label: "Task sub report",
    headings: ["Overview", "Key findings", "Follow-up steps"],
    facts: [`Task: ${task.data.title}`, ...rows.map((row) => `### Chat: ${row.title}\n${row.summary}`)].join("\n\n"),
  });

  const saved = await supabase.from("rollup_reports").insert({
    project_id: task.data.project_id,
    task_id: taskId,
    level: "task",
    period: "on_completion",
    title: task.data.title,
    body: written.text,
    model: written.model,
    source_ids: rows.map((row) => row.id),
  });

  if (saved.error) fail(saved.error);

  const ticked = await supabase
    .from("tasks")
    .update({ done: true, done_at: new Date().toISOString() })
    .eq("id", taskId);

  if (ticked.error) fail(ticked.error);
}

/** Re-opens a task. Its earlier sub report is kept; clearing again writes a new one. */
export async function reopenTask(taskId: string) {
  const { error } = await getSupabase().from("tasks").update({ done: false, done_at: null }).eq("id", taskId);
  if (error) fail(error);
}

// ------------------------------------------------------------------ project

export async function latestProjectReport(projectId: string): Promise<RollupReport | null> {
  const { data, error } = await getSupabase()
    .from("rollup_reports")
    .select("*")
    .eq("project_id", projectId)
    .eq("level", "project")
    .eq("period", "on_completion")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) fail(error);

  return (data as RollupReport | null) ?? null;
}

/** Consolidates the latest sub report of every cleared task into one project report. */
export async function generateProjectReport(projectId: string): Promise<void> {
  const supabase = getSupabase();

  const [project, tasks, reports] = await Promise.all([
    supabase.from("projects").select("name").eq("id", projectId).single(),
    supabase.from("tasks").select("id,title").eq("project_id", projectId).eq("done", true).order("created_at"),
    latestTaskReports(projectId),
  ]);

  if (project.error || !project.data) fail(project.error ?? { message: "Project not found." });
  if (tasks.error) fail(tasks.error);

  const sources = (tasks.data ?? []).map((task) => reports[task.id as string]).filter(Boolean);

  if (!sources.length) throw new Error("Clear at least one task first. The project report is built from task reports.");

  const written = await writeSections({
    title: project.data.name,
    label: "Project report",
    headings: ["Overview", "Task outcomes", "Follow-up steps"],
    facts: sources.map((source) => `### Task: ${source.title}\n${source.body}`).join("\n\n"),
  });

  const saved = await supabase.from("rollup_reports").insert({
    project_id: projectId,
    level: "project",
    period: "on_completion",
    title: project.data.name,
    body: written.text,
    model: written.model,
    source_ids: sources.map((source) => source.id),
  });

  if (saved.error) fail(saved.error);
}

// ------------------------------------------------------------ period reports

export type PeriodKind = Exclude<Period, "on_completion">;
export type PeriodLevel = "chat" | "task" | "project";

export const PERIODS: { id: PeriodKind; label: string }[] = [
  { id: "daily", label: "Daily" },
  { id: "weekly", label: "Weekly" },
  { id: "monthly", label: "Monthly" },
  { id: "quarterly", label: "Quarterly" },
  { id: "annual", label: "Annual" },
];

const pad = (value: number) => String(value).padStart(2, "0");
const isoDay = (date: Date) => `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;

/** First and last day (YYYY-MM-DD, inclusive) of the period that contains `day`. Weeks run Monday to Sunday. */
export function periodRange(period: PeriodKind, day: string): { start: string; end: string } {
  const [year, month, date] = day.split("-").map(Number);
  const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));

  switch (period) {
    case "daily":
      return { start: day, end: day };
    case "weekly": {
      const back = (utc(year, month - 1, date).getUTCDay() + 6) % 7;
      return { start: isoDay(utc(year, month - 1, date - back)), end: isoDay(utc(year, month - 1, date - back + 6)) };
    }
    case "monthly":
      return { start: isoDay(utc(year, month - 1, 1)), end: isoDay(utc(year, month, 0)) };
    case "quarterly": {
      const first = Math.floor((month - 1) / 3) * 3;
      return { start: isoDay(utc(year, first, 1)), end: isoDay(utc(year, first + 3, 0)) };
    }
    case "annual":
      return { start: `${year}-01-01`, end: `${year}-12-31` };
  }
}

/** Start and end of the window as timestamps, in the user's own time zone. */
function windowOf(start: string, end: string) {
  return { from: new Date(`${start}T00:00:00`).getTime(), to: new Date(`${end}T23:59:59.999`).getTime() };
}

const inside = (time: string, window: { from: number; to: number }) => {
  const value = Date.parse(time);
  return value >= window.from && value <= window.to;
};

const PERIOD_HEADINGS: Record<PeriodLevel, string[]> = {
  chat: ["Summary of work", "Key findings"],
  task: ["Progress", "Key findings", "Follow-up steps"],
  project: ["Overview", "Progress by task", "Follow-up steps"],
};

/**
 * Writes a period report from what was active between the start and end of the period:
 *  - chat:    summaries of the project's chats that had a question in the window
 *  - task:    the same, for one task's chats, plus its sub report if it was cleared in the window
 *  - project: sub reports of tasks cleared in the window, plus chats active in the window
 */
export async function generatePeriodReport(input: {
  projectId: string;
  level: PeriodLevel;
  taskId?: string;
  period: PeriodKind;
  day: string;
}): Promise<void> {
  const supabase = getSupabase();
  const { start, end } = periodRange(input.period, input.day);
  const window = windowOf(start, end);
  const span = start === end ? start : `${start} to ${end}`;

  if (input.level === "task" && !input.taskId) throw new Error("Choose a task first.");

  const [project, task] = await Promise.all([
    supabase.from("projects").select("name").eq("id", input.projectId).single(),
    input.level === "task"
      ? supabase.from("tasks").select("title,done_at").eq("id", input.taskId!).single()
      : Promise.resolve(null),
  ]);

  if (project.error || !project.data) fail(project.error ?? { message: "Project not found." });
  if (task?.error) fail(task.error);

  let chatQuery = supabase
    .from("analyses")
    .select("id,title,summary,analysis_runs(created_at)")
    .eq("project_id", input.projectId)
    .order("created_at", { ascending: true });

  if (input.level === "task") chatQuery = chatQuery.eq("task_id", input.taskId!);

  const chats = await chatQuery;
  if (chats.error) fail(chats.error);

  const parts: string[] = [];
  const sourceIds: string[] = [];

  // Task sub reports first, for the levels that include them.
  if (input.level !== "chat") {
    const reports = Object.values(await latestTaskReports(input.projectId)).filter(
      (report) => inside(report.created_at, window) && (input.level === "project" || report.task_id === input.taskId)
    );

    for (const report of reports) {
      parts.push(`### Task cleared: ${report.title}\n${report.body}`);
      sourceIds.push(report.id);
    }
  }

  for (const chat of chats.data ?? []) {
    const runs = (chat.analysis_runs ?? []) as { created_at: string }[];

    if (chat.summary && runs.some((run) => inside(run.created_at, window))) {
      parts.push(`### Chat: ${chat.title}\n${chat.summary}`);
      sourceIds.push(chat.id as string);
    }
  }

  if (!parts.length) {
    throw new Error(
      `Nothing to report for ${span}. Only chats with a summary count, and they need a question asked inside this period.`
    );
  }

  const label = PERIODS.find((item) => item.id === input.period)?.label ?? input.period;
  const subject = input.level === "task" ? task!.data!.title : project.data.name;

  const written = await writeSections({
    title: subject,
    label: `${label} ${input.level} report, ${span}`,
    headings: PERIOD_HEADINGS[input.level],
    facts: [`Period: ${span}`, `Subject: ${subject}`, ...parts].join("\n\n"),
  });

  const saved = await supabase.from("rollup_reports").insert({
    project_id: input.projectId,
    task_id: input.level === "task" ? input.taskId : null,
    level: input.level,
    period: input.period,
    period_start: start,
    period_end: end,
    title: `${subject}: ${span}`.slice(0, 200),
    body: written.text,
    model: written.model,
    source_ids: sourceIds,
  });

  if (saved.error) fail(saved.error);
}

/** Period reports of a project, newest first. */
export async function listPeriodReports(projectId: string): Promise<RollupReport[]> {
  const { data, error } = await getSupabase()
    .from("rollup_reports")
    .select("*")
    .eq("project_id", projectId)
    .neq("period", "on_completion")
    .order("created_at", { ascending: false })
    .limit(30);

  if (error) fail(error);

  return (data ?? []) as RollupReport[];
}
