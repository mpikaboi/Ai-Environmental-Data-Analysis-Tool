"use client";

import { useEffect, useState } from "react";
import DOMPurify from "dompurify";
import { downloadStoredFile, type StoredFile } from "../../lib/db";

const IMAGE_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
};

const TEXT_TYPES = new Set(["txt", "md", "json", "xml", "log"]);
const SHEET_TYPES = new Set(["xlsx", "xlsm", "xls", "ods", "csv"]);
const MAX_TEXT_CHARS = 400_000;
const MAX_ROWS_PER_SHEET = 2000;

type Sheet = { name: string; html: string; rows: number; shown: number };

type Loaded =
  | { kind: "pdf"; url: string }
  | { kind: "image"; url: string }
  | { kind: "text"; text: string }
  | { kind: "word"; html: string; notes: string[] }
  | { kind: "sheets"; sheets: Sheet[] }
  | { kind: "unsupported"; reason: string };

/** Converts a .docx to HTML using the browser build of mammoth (loaded only when needed). */
async function convertWord(blob: Blob) {
  // @ts-ignore - the browser build ships without its own type file
  const module: any = await import("mammoth/mammoth.browser");
  const mammothLib = module.default ?? module;
  return mammothLib.convertToHtml({ arrayBuffer: await blob.arrayBuffer() });
}

/** Escapes text so a cell value can never be read as HTML. */
function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Builds a table for one sheet from its cell values. The first row is shown as the header.
 * Only the first MAX_ROWS_PER_SHEET rows are drawn, so large workbooks open quickly.
 */
function buildSheetHtml(XLSX: typeof import("xlsx"), sheet: any): { html: string; rows: number; shown: number } {
  if (!sheet || !sheet["!ref"]) {
    return { html: "<p>This sheet is empty.</p>", rows: 0, shown: 0 };
  }

  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: "",
    raw: false,
  }) as unknown[][];

  const shown = Math.min(matrix.length, MAX_ROWS_PER_SHEET);
  const [head = [], ...body] = matrix.slice(0, shown);

  const headRow = `<tr>${head.map((cell) => `<th>${escapeHtml(cell)}</th>`).join("")}</tr>`;
  const bodyRows = body
    .map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`)
    .join("");

  return {
    html: `<table><thead>${headRow}</thead><tbody>${bodyRows}</tbody></table>`,
    rows: matrix.length,
    shown,
  };
}

/**
 * Views a stored file in the browser: PDF, images, text, Word (.docx), and spreadsheets
 * (.xlsx, .xls, .xlsm, .ods, .csv), each sheet shown as a table with its own tab.
 */
export function FileViewer({
  file,
  onClose,
}: {
  file: StoredFile;
  onClose: () => void;
}) {
  const extension = (file.name.split(".").pop() ?? "").toLowerCase();

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeSheet, setActiveSheet] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let objectUrl = "";
    let stage = "Reading the file";

    setLoading(true);
    setError("");
    setLoaded(null);
    setActiveSheet(0);

    (async () => {
      const blob = await downloadStoredFile(file);
      if (cancelled) return;

      if (extension === "pdf") {
        objectUrl = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
        setLoaded({ kind: "pdf", url: objectUrl });
        return;
      }

      if (IMAGE_TYPES[extension]) {
        objectUrl = URL.createObjectURL(new Blob([blob], { type: IMAGE_TYPES[extension] }));
        setLoaded({ kind: "image", url: objectUrl });
        return;
      }

      if (TEXT_TYPES.has(extension)) {
        const content = await blob.text();
        setLoaded({ kind: "text", text: content.slice(0, MAX_TEXT_CHARS) });
        return;
      }

      if (extension === "docx") {
        stage = "Converting the Word document";
        const result = await convertWord(blob);
        if (cancelled) return;

        setLoaded({
          kind: "word",
          html: DOMPurify.sanitize(result.value),
          notes: (result.messages ?? []).map((message: { message: string }) => message.message),
        });
        return;
      }

      if (SHEET_TYPES.has(extension)) {
        stage = "Reading the spreadsheet";
        const XLSX = await import("xlsx");
        const workbook = XLSX.read(await blob.arrayBuffer(), { type: "array" });
        if (cancelled) return;

        stage = "Building the sheet tables";
        const sheets: Sheet[] = workbook.SheetNames.map((name: string) => {
          const built = buildSheetHtml(XLSX, workbook.Sheets[name]);
          return { name, ...built };
        });

        setLoaded({ kind: "sheets", sheets });
        return;
      }

      if (extension === "doc") {
        setLoaded({
          kind: "unsupported",
          reason: "Old Word (.doc) files cannot be previewed in the browser. Save the file as .docx, or use Download.",
        });
        return;
      }

      setLoaded({
        kind: "unsupported",
        reason: `No preview is available for .${extension} files. Use Add to chat to analyse this file, or Download to open it on your computer.`,
      });
    })()
      .catch((failure) => {
        if (cancelled) return;

        console.error("File viewer failed:", failure);

        const message = failure instanceof Error ? failure.message : String(failure);
        setError(`${stage} failed: ${message}`);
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
    if (loading) {
      return <p style={{ opacity: 0.6 }}>Loading file… a large file can take a minute.</p>;
    }

    if (error) {
      return (
        <div role="alert" style={{ color: "#ff8a8a", display: "grid", gap: 6 }}>
          <strong>This file could not be previewed.</strong>
          <small>{error}</small>
        </div>
      );
    }

    if (!loaded) return null;

    if (loaded.kind === "pdf") {
      return (
        <iframe
          src={loaded.url}
          title={file.name}
          style={{ width: "100%", height: "100%", border: 0, background: "#fff" }}
        />
      );
    }

    if (loaded.kind === "image") {
      return (
        <div style={{ display: "grid", placeItems: "center", height: "100%" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={loaded.url} alt={file.name} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
        </div>
      );
    }

    if (loaded.kind === "text") {
      return (
        <pre style={{ margin: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: 12, lineHeight: 1.6 }}>
          {loaded.text || "This file is empty."}
        </pre>
      );
    }

    if (loaded.kind === "word") {
      return (
        <div>
          {loaded.notes.length > 0 && (
            <small style={{ opacity: 0.7, display: "block", marginBottom: 10 }}>
              Some formatting could not be shown ({loaded.notes.length} note{loaded.notes.length === 1 ? "" : "s"}). The text is complete.
            </small>
          )}
          <div className="file-preview" dangerouslySetInnerHTML={{ __html: loaded.html }} />
        </div>
      );
    }

    if (loaded.kind === "sheets") {
      const current = loaded.sheets[activeSheet] ?? loaded.sheets[0];

      return (
        <div style={{ display: "grid", gap: 10 }}>
          {loaded.sheets.length > 1 && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {loaded.sheets.map((sheet, index) => (
                <button
                  key={`${sheet.name}-${index}`}
                  type="button"
                  className={index === activeSheet ? "primary-button" : "secondary-button"}
                  style={{ padding: "4px 10px", fontSize: 12 }}
                  onClick={() => setActiveSheet(index)}
                >
                  {sheet.name} ({sheet.rows.toLocaleString()} rows)
                </button>
              ))}
            </div>
          )}

          {current && current.rows > current.shown && (
            <small style={{ opacity: 0.7 }}>
              Showing the first {current.shown.toLocaleString()} of {current.rows.toLocaleString()} rows.
            </small>
          )}

          <div className="file-preview" dangerouslySetInnerHTML={{ __html: current?.html ?? "" }} />
        </div>
      );
    }

    return <p style={{ opacity: 0.7, fontSize: 13 }}>{loaded.reason}</p>;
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
      <style>{`
        .file-preview { color: var(--foreground, inherit); overflow: auto; }
        .file-preview table { border-collapse: collapse; font-size: 12px; }
        .file-preview td, .file-preview th {
          border: 1px solid var(--border);
          padding: 4px 8px;
          white-space: nowrap;
          text-align: left;
        }
        .file-preview th { position: sticky; top: 0; background: var(--surface); font-weight: 600; }
        .file-preview p { margin: 0 0 10px; line-height: 1.6; }
        .file-preview h1, .file-preview h2, .file-preview h3 { margin: 14px 0 8px; }
        .file-preview img { max-width: 100%; height: auto; }
        .file-preview ul, .file-preview ol { margin: 0 0 10px 20px; }
      `}</style>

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
          <strong style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{file.name}</strong>
          <button type="button" className="secondary-button" onClick={onClose} aria-label="Close viewer">
            Close
          </button>
        </div>

        <div style={{ padding: 16, overflow: "auto", minHeight: 0 }}>{renderBody()}</div>
      </div>
    </div>
  );
}