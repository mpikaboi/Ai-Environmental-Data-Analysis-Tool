"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import {
  addTask,
  createProject,
  deleteFile,
  deleteProject,
  deleteTask,
  getFileUrl,
  getOverview,
  listAllTasks,
  listFiles,
  listProjects,
  parseTasks,
  type ConversationSummary,
  type StoredFile,
} from "../../lib/db";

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
import { ReportsView } from "./ReportsView";
import { ReportHierarchy } from "./ReportHierarchy";
import { clearTask, reopenTask } from "../../lib/rollups";
import { FileViewer } from "./FileViewer";
import { FileActionsMenu } from "./FileActionsMenu";
import { isTableFile } from "../../lib/dataExplorer";
import { isSectionFile } from "../../lib/sections";

type Props = {
  page: string;
  ready: boolean;
  error: string;
  dataVersion: number;
  conversations: ConversationSummary[];
  onAddFiles: () => void;
  onNavigate: (page: string) => void;
  onOpenChat: (id: string) => void;
  onChanged: () => void;
  onAttachToChat: (file: StoredFile) => void;
  onOpenSections: (file: StoredFile) => void;
  onOpenExplorer: (file: StoredFile) => void;
};

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024)
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

// ---------------------------------------------------------------- Overview

function OverviewView({
  ready,
  version,
  conversations,
  onAddFiles,
  onNavigate,
  onOpenChat,
}: {
  ready: boolean;
  version: number;
  conversations: ConversationSummary[];
  onAddFiles: () => void;
  onNavigate: (page: string) => void;
  onOpenChat: (id: string) => void;
}) {
  const { data, error, loading } = useLoad(getOverview, ready, version);

  const stats = data
    ? [
        { label: "PROJECTS", value: String(data.projects) },
        { label: "FILES", value: String(data.files) },
        { label: "ANALYSES", value: String(data.analyses) },
        { label: "OPEN TASKS", value: String(data.openTasks) },
        { label: "STORAGE USED", value: formatBytes(data.storageBytes) },
      ]
    : [];

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <Heading
        kicker="WORKSPACE"
        title="Overview"
        text="A live summary of your projects, files and analyses."
        action={
          <button className="primary-button" onClick={() => onNavigate("AI Geologist")}>
            Start an analysis ↗
          </button>
        }
      />

      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}
      {loading && <p style={muted}>Loading your workspace…</p>}

      {data && (
        <>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
              gap: 14,
            }}
          >
            {stats.map((stat) => (
              <div className="surface" key={stat.label} style={{ padding: 18 }}>
                <span
                  style={{ color: "var(--muted)", fontSize: 9, letterSpacing: 1.4 }}
                >
                  {stat.label}
                </span>
                <div style={{ fontSize: 30, fontWeight: 700, marginTop: 10 }}>
                  {stat.value}
                </div>
              </div>
            ))}
          </div>

          <div className="surface" style={{ padding: "18px 20px" }}>
            <div className="lower-heading">
              <h2>Recent analyses</h2>
              <span className="quiet-label">Latest 5</span>
            </div>

            <style>{`
              .recent-chat { transition: background .15s, border-color .15s; }
              .recent-chat:hover { background: var(--row-hover); border-color: var(--row-hover-border); }
              .recent-chat:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
            `}</style>

            {conversations.length === 0 ? (
              <Empty
                title="No analyses yet"
                text="Add a dataset and ask the AI Geologist a question. Every result is saved here."
                action={
                  <button className="secondary-button" onClick={onAddFiles}>
                    ＋ Add dataset
                  </button>
                }
              />
            ) : (
              conversations.slice(0, 5).map((chat) => (
                <button
                  key={chat.id}
                  type="button"
                  className="recent-chat"
                  onClick={() => onOpenChat(chat.id)}
                  aria-label={`Open chat: ${chat.title}`}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 13,
                    width: "100%",
                    marginTop: 10,
                    padding: "11px 13px",
                    textAlign: "left",
                    font: "inherit",
                    color: "inherit",
                    cursor: "pointer",
                    background: "var(--row-bg)",
                    border: "1px solid var(--border)",
                    borderRadius: 10,
                  }}
                >
                  <span className="activity-icon" aria-hidden="true">✳</span>

                  <span style={{ flex: 1, minWidth: 0, display: "grid", gap: 3 }}>
                    <strong
                      style={{
                        fontSize: 12,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {chat.title}
                    </strong>
                    <small style={{ color: "var(--muted)", fontSize: 10 }}>
                      Updated {formatDate(chat.updated_at)}
                    </small>
                  </span>

                  <span style={{ color: "var(--accent-text)", fontSize: 11, fontWeight: 600 }}>
                    Open ↗
                  </span>
                </button>
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Projects

function ProjectsView({
  ready,
  version,
  conversations,
  onOpenChat,
  onChanged,
}: {
  ready: boolean;
  version: number;
  conversations: ConversationSummary[];
  onOpenChat: (id: string) => void;
  onChanged: () => void;
}) {
  const { data, error, loading } = useLoad(listProjects, ready, version);
  const { data: allTasks } = useLoad(listAllTasks, ready, version);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [tasksText, setTasksText] = useState("");
  const [showTasks, setShowTasks] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [newTask, setNewTask] = useState("");
  const [clearingId, setClearingId] = useState("");

  const taskCount = parseTasks(tasksText).length;

  async function attempt(action: () => Promise<void>, fallback: string) {
    setActionError("");

    try {
      await action();
      onChanged();
    } catch (failure) {
      setActionError(messageOf(failure, fallback));
    }
  }

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    if (busy) return;

    if (!name.trim()) {
      setActionError("Type a project name first, then press New project.");
      return;
    }

    setBusy(true);

    await attempt(async () => {
      await createProject(name.trim(), description.trim() || null, parseTasks(tasksText));
      setName("");
      setDescription("");
      setTasksText("");
      setShowTasks(false);
    }, "Could not create the project.");

    setBusy(false);
  }

  async function handleDelete(id: string, projectName: string) {
    const confirmed = window.confirm(
      `Delete the project "${projectName}" and its tasks? Its files and chats are kept, they just stop belonging to a project.`
    );
    if (!confirmed) return;

    if (expanded === id) setExpanded(null);

    await attempt(() => deleteProject(id), "Could not delete the project.");
  }

  async function handleAddTask(event: FormEvent, projectId: string) {
    event.preventDefault();
    const title = newTask.trim();
    if (!title) return;

    setNewTask("");

    await attempt(() => addTask(projectId, title), "Could not add the task.");
  }

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <Heading
        kicker="WORKSPACE"
        title="Projects"
        text="Group related chats, datasets and to-do items together."
      />

      <form
        className="surface"
        onSubmit={handleCreate}
        style={{ padding: 18, display: "grid", gap: 10 }}
      >
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <input
            style={{ ...inputStyle, flex: "1 1 200px" }}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Project name, e.g. Kitwe copper survey"
            maxLength={120}
            aria-label="Project name"
          />
          <input
            style={{ ...inputStyle, flex: "2 1 260px" }}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Description (optional)"
            aria-label="Project description"
          />
          <button className="primary-button" type="submit" disabled={busy}>
            {busy ? "Creating…" : "＋ New project"}
          </button>
        </div>

        {showTasks ? (
          <textarea
            style={{ ...inputStyle, resize: "vertical", minHeight: 78, lineHeight: 1.5 }}
            value={tasksText}
            onChange={(event) => setTasksText(event.target.value)}
            placeholder={"Tasks (optional), one per line\nRe-check sample coordinates\nRun a second assay comparison"}
            aria-label="Project tasks, one per line"
          />
        ) : (
          <div>
            <button
              type="button"
              onClick={() => setShowTasks(true)}
              style={{
                background: "none",
                border: 0,
                padding: 0,
                color: "var(--accent-text)",
                fontSize: 11,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              ＋ Add tasks (optional)
            </button>
          </div>
        )}

        {showTasks && taskCount > 0 && (
          <span style={{ ...muted, fontSize: 10 }}>
            {taskCount} task{taskCount === 1 ? "" : "s"} will be added.
          </span>
        )}
      </form>

      {(error || actionError) && (
        <div className="inline-error" role="alert">
          {actionError || error}
        </div>
      )}
      {loading && <p style={muted}>Loading projects…</p>}

      {data && (
        <div className="surface" style={{ padding: "6px 20px 14px" }}>
          {data.length === 0 ? (
            <Empty
              title="No projects yet"
              text="Create a project above, or add a chat to a new project right after you ask your question."
            />
          ) : (
            data.map((project) => {
              const tasks = (allTasks ?? []).filter((task) => task.project_id === project.id);
              const open = tasks.filter((task) => !task.done).length;
              const chats = conversations.filter((chat) => chat.project_id === project.id);
              const isOpen = expanded === project.id;

              return (
                <div key={project.id}>
                  <div className="dataset-row">
                    <div className="file-type-icon">▦</div>
                    <div className="dataset-info">
                      <strong>{project.name}</strong>
                      <small>
                        {project.file_count} file{project.file_count === 1 ? "" : "s"} ·{" "}
                        {project.analysis_count} chat{project.analysis_count === 1 ? "" : "s"} ·{" "}
                        {tasks.length ? `${open} of ${tasks.length} tasks open` : "no tasks"} ·
                        created {formatDate(project.created_at)}
                        {project.description ? ` · ${project.description}` : ""}
                      </small>
                    </div>
                    <button
                      className="secondary-button"
                      aria-expanded={isOpen}
                      onClick={() => {
                        setExpanded(isOpen ? null : project.id);
                        setNewTask("");
                      }}
                    >
                      {isOpen ? "Hide ▴" : "Open ▾"}
                    </button>
                    <button
                      className="secondary-button"
                      style={dangerButton}
                      onClick={() => handleDelete(project.id, project.name)}
                    >
                      Delete
                    </button>
                  </div>

                  {isOpen && (
                    <div style={{ padding: "4px 4px 18px 54px", display: "grid", gap: 16 }}>
                      <div>
                        <span style={{ color: "var(--muted)", fontSize: 9, letterSpacing: 1.3 }}>
                          TASKS
                        </span>

                        {tasks.length === 0 && (
                          <p style={{ ...muted, margin: "8px 0 0", fontSize: 11 }}>
                            No tasks yet. Tasks are optional.
                          </p>
                        )}

                        {tasks.map((task) => (
                          <div
                            key={task.id}
                            style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 9 }}
                          >
                            <input
                              type="checkbox"
                              checked={task.done}
                              disabled={clearingId === task.id}
                              onChange={async () => {
                                // Ticking writes the task sub report from the approved chat summaries.
                                setClearingId(task.id);
                                await attempt(
                                  () => (task.done ? reopenTask(task.id) : clearTask(task.id)),
                                  "Could not update the task."
                                );
                                setClearingId("");
                              }}
                              aria-label={`Mark "${task.title}" as ${task.done ? "not done" : "done"}`}
                              style={{ accentColor: "#44bfb5", width: 15, height: 15, cursor: "pointer" }}
                            />

                            <span
                              style={{
                                flex: 1,
                                minWidth: 0,
                                fontSize: 12,
                                lineHeight: 1.45,
                                overflowWrap: "anywhere",
                                color: task.done ? "var(--muted)" : "var(--foreground)",
                                textDecoration: task.done ? "line-through" : "none",
                              }}
                            >
                              {task.title}
                            </span>

                            {clearingId === task.id && <small style={muted}>Writing sub report…</small>}

                            <button
                              aria-label={`Delete task "${task.title}"`}
                              onClick={() =>
                                attempt(() => deleteTask(task.id), "Could not delete the task.")
                              }
                              style={{
                                background: "none",
                                border: 0,
                                color: "var(--muted)",
                                cursor: "pointer",
                                fontSize: 16,
                              }}
                            >
                              ×
                            </button>
                          </div>
                        ))}

                        <form
                          onSubmit={(event) => handleAddTask(event, project.id)}
                          style={{ display: "flex", gap: 8, marginTop: 12 }}
                        >
                          <input
                            style={{ ...inputStyle, flex: 1 }}
                            value={newTask}
                            onChange={(event) => setNewTask(event.target.value)}
                            placeholder="Add a task…"
                            maxLength={300}
                            aria-label="New task"
                          />
                          <button className="secondary-button" type="submit" disabled={!newTask.trim()}>
                            Add
                          </button>
                        </form>
                      </div>

                      <div>
                        <span style={{ color: "var(--muted)", fontSize: 9, letterSpacing: 1.3 }}>
                          CHATS IN THIS PROJECT
                        </span>

                        {chats.length === 0 ? (
                          <p style={{ ...muted, margin: "8px 0 0", fontSize: 11 }}>
                            None yet. Open a chat and use &quot;Add to project&quot;.
                          </p>
                        ) : (
                          chats.map((chat) => (
                            <button
                              key={chat.id}
                              onClick={() => onOpenChat(chat.id)}
                              style={{
                                display: "block",
                                width: "100%",
                                textAlign: "left",
                                marginTop: 8,
                                padding: "9px 11px",
                                borderRadius: 8,
                                border: "1px solid var(--border)",
                                background: "var(--row-bg-2)",
                                color: "var(--foreground)",
                                fontSize: 12,
                                cursor: "pointer",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                              }}
                            >
                              ✳ {chat.title}
                            </button>
                          ))
                        )}
                      </div>

                      <ReportHierarchy
                        projectId={project.id}
                        tasks={tasks}
                        ready={ready}
                        version={version}
                        onChanged={onChanged}
                      />
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- My Files

function FilesView({
  ready,
  version,
  onAddFiles,
  onChanged,
  onAttachToChat,
  onOpenSections,
  onOpenExplorer,
}: {
  ready: boolean;
  version: number;
  onAddFiles: () => void;
  onChanged: () => void;
  onAttachToChat: (file: StoredFile) => void;
  onOpenSections: (file: StoredFile) => void;
  onOpenExplorer: (file: StoredFile) => void;
}) {
  const { data, error, loading } = useLoad(listFiles, ready, version);
  const [actionError, setActionError] = useState("");
  const [viewing, setViewing] = useState<StoredFile | null>(null);

  async function handleDownload(file: StoredFile) {
    setActionError("");

    try {
      // The link is a short-lived signed URL that downloads the original file.
      window.location.assign(await getFileUrl(file));
    } catch (failure) {
      setActionError(messageOf(failure, "Could not download the file."));
    }
  }

  async function handleDelete(file: StoredFile) {
    if (!window.confirm(`Delete "${file.name}"? This cannot be undone.`)) return;

    setActionError("");

    try {
      await deleteFile(file);
      onChanged();
    } catch (failure) {
      setActionError(messageOf(failure, "Could not delete the file."));
    }
  }

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <Heading
        kicker="WORKSPACE"
        title="My Files"
        text="Your original datasets, kept exactly as uploaded."
        action={
          <button className="primary-button" onClick={onAddFiles}>
            ＋ Add files
          </button>
        }
      />

      {(error || actionError) && (
        <div className="inline-error" role="alert">
          {actionError || error}
        </div>
      )}
      {loading && <p style={muted}>Loading files…</p>}

      {data && (
        <div className="surface" style={{ padding: "6px 20px 14px" }}>
          {data.length === 0 ? (
            <Empty
              title="No files yet"
              text="Files you add are stored privately and listed here."
              action={
                <button className="secondary-button" onClick={onAddFiles}>
                  ＋ Add files
                </button>
              }
            />
          ) : (
            data.map((file) => (
              <div className="dataset-row" key={file.id}>
                <div className="file-type-icon">
                  {file.file_type.replace(".", "").slice(0, 4).toUpperCase() || "FILE"}
                </div>
                <div className="dataset-info">
                  <strong>{file.name}</strong>
                  <small>
                    {formatBytes(file.size_bytes)} · {file.project_name ?? "No project"} ·{" "}
                    {formatDate(file.created_at)}
                  </small>
                </div>
                <button className="secondary-button" onClick={() => setViewing(file)}>
                  View
                </button>
                {isTableFile(file.name) && (
                  <button className="secondary-button" onClick={() => onOpenExplorer(file)}>
                    Explore data
                  </button>
                )}
                {isSectionFile(file.name) && (
                  <button className="secondary-button" onClick={() => onOpenSections(file)}>
                    Sections
                  </button>
                )}
                <FileActionsMenu
                  file={file}
                  onAddToChat={() => onAttachToChat(file)}
                  onChanged={onChanged}
                />
                <button className="secondary-button" onClick={() => handleDownload(file)}>
                  Download
                </button>
                <button
                  className="secondary-button"
                  style={dangerButton}
                  onClick={() => handleDelete(file)}
                >
                  Delete
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {viewing && <FileViewer file={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}

// ------------------------------------------------------------------ Router

export function WorkspaceView({
  page,
  ready,
  error,
  dataVersion,
  conversations,
  onAddFiles,
  onNavigate,
  onOpenChat,
  onChanged,
  onAttachToChat,
  onOpenSections,
  onOpenExplorer,
}: Props) {
  if (error) {
    return (
      <div className="inline-error" role="alert">
        {error}
      </div>
    );
  }

  if (!ready) {
    return <p style={muted}>Connecting to your workspace…</p>;
  }

  if (page === "Projects") {
    return (
      <ProjectsView
        ready={ready}
        version={dataVersion}
        conversations={conversations}
        onOpenChat={onOpenChat}
        onChanged={onChanged}
      />
    );
  }

  if (page === "Reports") {
    return <ReportsView ready={ready} version={dataVersion} onOpenChat={onOpenChat} />;
  }

  if (page === "My Files") {
    return (
      <FilesView
        ready={ready}
        version={dataVersion}
        onAddFiles={onAddFiles}
        onChanged={onChanged}
        onAttachToChat={onAttachToChat}
        onOpenSections={onOpenSections}
        onOpenExplorer={onOpenExplorer}
      />
    );
  }

  return (
    <OverviewView
      ready={ready}
      version={dataVersion}
      conversations={conversations}
      onAddFiles={onAddFiles}
      onNavigate={onNavigate}
      onOpenChat={onOpenChat}
    />
  );
}
