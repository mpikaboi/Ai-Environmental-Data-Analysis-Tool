"use client";

import { useEffect, useState } from "react";
import type { CSSProperties, FormEvent } from "react";
import { parseTasks, type Project } from "../../lib/db";

type Props = {
  projects: Project[];
  currentProjectId: string | null;
  onAssign: (projectId: string | null) => Promise<void>;
  onCreate: (input: {
    name: string;
    description: string | null;
    tasks: string[];
  }) => Promise<void>;
  onClose: () => void;
};

const inputStyle: CSSProperties = {
  width: "100%",
  background: "var(--field-bg)",
  border: "1px solid var(--border)",
  borderRadius: 8,
  color: "var(--foreground)",
  padding: "9px 11px",
  fontSize: 12,
  outline: "none",
};

const labelStyle: CSSProperties = {
  display: "grid",
  gap: 6,
  fontSize: 9,
  letterSpacing: 1.2,
  color: "var(--muted)",
};

export function AddToProject({
  projects,
  currentProjectId,
  onAssign,
  onCreate,
  onClose,
}: Props) {
  const [selected, setSelected] = useState(currentProjectId ?? "");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [tasksText, setTasksText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    window.addEventListener("keydown", onKeyDown);

    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");

    try {
      await action();
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : "Something went wrong."
      );
      setBusy(false);
    }
    // On success the parent closes this popover, so there is nothing to reset.
  }

  function handleAssign(event: FormEvent) {
    event.preventDefault();
    if (busy) return;

    void run(() => onAssign(selected || null));
  }

  function handleCreate(event: FormEvent) {
    event.preventDefault();
    if (busy) return;

    if (!name.trim()) {
      setError("Type a project name first.");
      return;
    }

    void run(() =>
      onCreate({
        name: name.trim(),
        description: description.trim() || null,
        tasks: parseTasks(tasksText),
      })
    );
  }

  const taskCount = parseTasks(tasksText).length;

  return (
    <>
      <div
        onClick={onClose}
        style={{ position: "fixed", inset: 0, zIndex: 29 }}
        aria-hidden="true"
      />

      <div
        className="surface"
        role="dialog"
        aria-label="Add this chat to a project"
        style={{
          position: "absolute",
          top: "calc(100% + 8px)",
          right: 0,
          zIndex: 30,
          width: "min(360px, calc(100vw - 32px))",
          maxHeight: "min(70dvh, 560px)",
          overflowY: "auto",
          padding: 18,
          background: "var(--popover-bg)",
          boxShadow: "var(--popover-shadow)",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <strong style={{ fontSize: 14 }}>Add this chat to a project</strong>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            style={{ background: "none", border: 0, color: "var(--muted)", fontSize: 18, cursor: "pointer" }}
          >
            ×
          </button>
        </div>

        <p style={{ margin: "6px 0 14px", fontSize: 11, color: "var(--muted)", lineHeight: 1.5 }}>
          The chat and any datasets it uses will belong to the project.
        </p>

        {projects.length > 0 && (
          <form onSubmit={handleAssign} style={{ display: "grid", gap: 10 }}>
            <label style={labelStyle}>
              EXISTING PROJECT
              <select
                value={selected}
                onChange={(event) => setSelected(event.target.value)}
                style={inputStyle}
              >
                <option value="">No project</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </label>

            <button
              className="secondary-button"
              type="submit"
              disabled={busy || selected === (currentProjectId ?? "")}
              style={{ padding: "9px 12px", fontSize: 11 }}
            >
              Save
            </button>
          </form>
        )}

        {projects.length > 0 && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              margin: "16px 0",
              fontSize: 9,
              letterSpacing: 1.3,
              color: "var(--muted)",
            }}
          >
            <span style={{ flex: 1, height: 1, background: "var(--border)" }} />
            OR CREATE A NEW ONE
            <span style={{ flex: 1, height: 1, background: "var(--border)" }} />
          </div>
        )}

        <form onSubmit={handleCreate} style={{ display: "grid", gap: 10 }}>
          <label style={labelStyle}>
            PROJECT NAME
            <input
              style={inputStyle}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Kitwe copper survey"
              maxLength={120}
            />
          </label>

          <label style={labelStyle}>
            DESCRIPTION (OPTIONAL)
            <input
              style={inputStyle}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="What is this project about?"
            />
          </label>

          <label style={labelStyle}>
            TASKS (OPTIONAL, ONE PER LINE)
            <textarea
              style={{ ...inputStyle, resize: "vertical", minHeight: 74, lineHeight: 1.5 }}
              value={tasksText}
              onChange={(event) => setTasksText(event.target.value)}
              placeholder={"Re-check sample coordinates\nRun a second assay comparison"}
            />
          </label>

          <button
            className="primary-button"
            type="submit"
            disabled={busy}
            style={{ padding: "11px 12px", fontSize: 11 }}
          >
            {busy
              ? "Saving…"
              : taskCount
                ? `Create project with ${taskCount} task${taskCount === 1 ? "" : "s"}`
                : "Create project"}
          </button>
        </form>

        {error && (
          <div
            className="inline-error"
            role="alert"
            style={{ marginTop: 12, padding: "9px 11px", borderRadius: 8, fontSize: 11, lineHeight: 1.45 }}
          >
            {error}
          </div>
        )}
      </div>
    </>
  );
}
