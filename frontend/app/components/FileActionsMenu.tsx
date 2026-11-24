"use client";

import { useEffect, useState } from "react";
import { listProjects, type Project, type StoredFile } from "../../lib/db";
import { assignFileToProject } from "../../lib/fileActions";

export function FileActionsMenu({
  file,
  onAddToChat,
  onChanged,
}: {
  file: StoredFile;
  onAddToChat: () => void;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [projects, setProjects] = useState<Project[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!open) return;

    listProjects()
      .then(setProjects)
      .catch(() => setMessage("Could not load projects."));
  }, [open]);

  async function moveToProject(projectId: string | null) {
    setBusy(true);
    setMessage("");

    try {
      await assignFileToProject(file, projectId);
      setOpen(false);
      onChanged();
    } catch (failure) {
      setMessage(failure instanceof Error ? failure.message : "Could not update the file.");
    } finally {
      setBusy(false);
    }
  }

  const itemStyle = {
    display: "block",
    width: "100%",
    textAlign: "left" as const,
    padding: "8px 10px",
    borderRadius: 8,
    border: "none",
    background: "transparent",
    color: "inherit",
    fontSize: 13,
    cursor: "pointer",
  };

  return (
    <div style={{ position: "relative" }}>
      <button
        type="button"
        className="secondary-button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
      >
        Add ▾
      </button>

      {open && (
        <div
          role="menu"
          style={{
            position: "absolute",
            right: 0,
            top: "calc(100% + 6px)",
            zIndex: 20,
            minWidth: 230,
            display: "grid",
            gap: 2,
            padding: 8,
            borderRadius: 10,
            border: "1px solid var(--border)",
            background: "var(--surface-raised)",
            boxShadow: "var(--modal-shadow)",
          }}
        >
          <button
            type="button"
            role="menuitem"
            style={itemStyle}
            onClick={() => {
              setOpen(false);
              onAddToChat();
            }}
          >
            Add to chat
          </button>

          <div style={{ fontSize: 11, letterSpacing: 1, opacity: 0.6, padding: "8px 10px 4px" }}>
            ADD TO PROJECT
          </div>

          {projects.length === 0 && !message && (
            <div style={{ fontSize: 12, opacity: 0.6, padding: "4px 10px" }}>
              No projects yet. Create one in Projects.
            </div>
          )}

          {projects.map((project) => (
            <button
              key={project.id}
              type="button"
              role="menuitem"
              style={itemStyle}
              disabled={busy}
              onClick={() => moveToProject(project.id)}
            >
              {project.name}
              {file.project_id === project.id ? "  ✓" : ""}
            </button>
          ))}

          {file.project_id && (
            <button
              type="button"
              role="menuitem"
              style={{ ...itemStyle, opacity: 0.8 }}
              disabled={busy}
              onClick={() => moveToProject(null)}
            >
              Remove from project
            </button>
          )}

          {message && (
            <div role="alert" style={{ fontSize: 12, color: "#ff8a8a", padding: "4px 10px" }}>
              {message}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
