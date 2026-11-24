"use client";

import { useEffect, useState } from "react";
import { downloadStoredFile, type StoredFile } from "../../lib/db";

const MIME_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
};

const TEXT_TYPES = new Set(["txt", "csv", "json", "xml", "md"]);
const MAX_TEXT_CHARS = 200_000;

export function FileViewer({
  file,
  onClose,
}: {
  file: StoredFile;
  onClose: () => void;
}) {
  const extension = (file.name.split(".").pop() ?? "").toLowerCase();

  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    let objectUrl = "";

    setLoading(true);
    setError("");
    setUrl("");
    setText("");

    downloadStoredFile(file)
      .then(async (blob) => {
        if (cancelled) return;

        if (TEXT_TYPES.has(extension)) {
          const content = await blob.text();
          if (!cancelled) setText(content.slice(0, MAX_TEXT_CHARS));
        } else if (MIME_TYPES[extension]) {
          objectUrl = URL.createObjectURL(
            new Blob([blob], { type: MIME_TYPES[extension] }),
          );
          if (!cancelled) setUrl(objectUrl);
        }
      })
      .catch((failure) => {
        if (!cancelled) {
          setError(failure instanceof Error ? failure.message : "Could not open this file.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file.id, extension]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  function renderBody() {
    if (loading) return <p style={{ opacity: 0.6 }}>Loading file…</p>;
    if (error) return <p role="alert" style={{ color: "#ff8a8a" }}>{error}</p>;

    if (url && extension === "pdf") {
      return (
        <iframe
          src={url}
          title={file.name}
          style={{ width: "100%", height: "100%", border: 0, background: "#fff" }}
        />
      );
    }

    if (url) {
      return (
        <div style={{ display: "grid", placeItems: "center", height: "100%" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt={file.name} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
        </div>
      );
    }

    if (TEXT_TYPES.has(extension)) {
      return (
        <pre
          style={{
            margin: 0,
            whiteSpace: "pre-wrap",
            overflowWrap: "anywhere",
            fontSize: 12,
            lineHeight: 1.6,
          }}
        >
          {text || "This file is empty."}
        </pre>
      );
    }

    return (
      <p style={{ opacity: 0.7, fontSize: 13 }}>
        No preview is available for .{extension} files. Use Add to chat to analyse
        this file, or Download to open it on your computer.
      </p>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`View ${file.name}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 50,
        background: "rgba(0, 0, 0, 0.6)",
        display: "grid",
        placeItems: "center",
        padding: 24,
      }}
    >
      <div
        style={{
          width: "min(960px, 100%)",
          height: "min(80vh, 760px)",
          display: "grid",
          gridTemplateRows: "auto 1fr",
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: 14,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            padding: "12px 16px",
            borderBottom: "1px solid var(--border)",
          }}
        >
          <strong style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {file.name}
          </strong>
          <button type="button" className="secondary-button" onClick={onClose} aria-label="Close viewer">
            Close
          </button>
        </div>

        <div style={{ padding: 16, overflow: "auto", minHeight: 0 }}>{renderBody()}</div>
      </div>
    </div>
  );
}
