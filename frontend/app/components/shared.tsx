"use client";

// Small helpers shared by the workspace screens (Overview, Projects, My Files,
// Saved Analyses and Reports).

import { useEffect, useState } from "react";
import type { CSSProperties, ReactNode } from "react";

export const muted: CSSProperties = { color: "var(--muted)", fontSize: 12, margin: 0 };

export const inputStyle: CSSProperties = {
  background: "var(--field-bg)",
  border: "1px solid var(--border)",
  borderRadius: 8,
  color: "var(--foreground)",
  padding: "10px 12px",
  fontSize: 12,
  outline: "none",
  minWidth: 0,
};

export const dangerButton: CSSProperties = {
  color: "var(--error-text)",
  background: "var(--error-bg)",
  borderColor: "var(--error-border)",
};

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024)
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function messageOf(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

/** Loads data once the workspace is ready, and again whenever `version` changes. */
export function useLoad<T>(load: () => Promise<T>, enabled: boolean, version: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;

    load()
      .then((result) => {
        if (cancelled) return;
        setData(result);
        setError("");
      })
      .catch((failure) => {
        if (!cancelled) setError(messageOf(failure, "Could not load your data."));
      });

    return () => {
      cancelled = true;
    };
    // `load` is a stable module function; reload only on these inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, version]);

  return { data, error, loading: enabled && data === null && !error };
}

export function Heading({
  kicker,
  title,
  text,
  action,
}: {
  kicker: string;
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="section-heading" style={{ marginBottom: 18 }}>
      <div>
        <div className="section-kicker">{kicker}</div>
        <h2 style={{ fontSize: 22 }}>{title}</h2>
        <p style={{ fontSize: 12 }}>{text}</p>
      </div>
      {action}
    </div>
  );
}

export function Empty({
  title,
  text,
  action,
}: {
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-activity" style={{ marginTop: 6 }}>
      <span>◷</span>
      <div>
        <strong>{title}</strong>
        <small>{text}</small>
      </div>
      {action && <div style={{ marginLeft: "auto" }}>{action}</div>}
    </div>
  );
}
