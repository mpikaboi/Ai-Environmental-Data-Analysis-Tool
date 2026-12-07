"use client";

import { useEffect, useState } from "react";
import { listFiles } from "../../lib/db";
import {
  isSectionFile,
  getSectionText,
  getSections,
  readFileIntoSections,
  sectionChars,
  type PickedSection,
  type SectionListing,
  type SectionPick,
} from "../../lib/sections";
import { inputStyle, messageOf, muted, useLoad } from "./viewKit";

/**
 * Dedicated page for working with the sections of large files.
 * Pick sections to load into the chat, preview them, and swap them for others at any time.
 * Small files are not split: they are shown whole and analysed as a whole.
 */


const KINDS: Record<string, string> = {
  text: "Text",
  tables: "Tables",
  mixed: "Text and tables",
  table: "Table",
  images: "Images only",
};

export function SectionsPage({
  startFileId,
  pick,
  onChange,
  onBack,
}: {
  startFileId: string | null;
  pick: SectionPick;
  /** Replaces the sections used from one file. */
  onChange: (fileId: string, picked: PickedSection[]) => void;
  onBack: () => void;
}) {
  // Every file the user has stored, so sections are available at any time, not only inside a chat.
  const stored = useLoad(listFiles, true, 0);
  const files = (stored.data ?? []).filter((item) => isSectionFile(item.name));
  const [fileId, setFileId] = useState(startFileId ?? "");

  // Start on the requested file, or the first one once the list has loaded.
  useEffect(() => {
    if (!fileId && files.length) setFileId(files[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stored.data]);
  const [listing, setListing] = useState<SectionListing | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("");
  const [kind, setKind] = useState("all");
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [previewText, setPreviewText] = useState("");

  const file = files.find((item) => item.id === fileId);
  const picked = pick[fileId] ?? [];
  const used = sectionChars(pick);
  const limit = listing?.char_limit ?? 0;
  const loaded = (stored.data ?? []).flatMap((item) => (pick[item.id] ?? []).map((section) => ({ ...section, fileId: item.id, file: item.name })));

  // Open a file: show its saved sections, or read it now (large files are split, small ones are shown whole).
  useEffect(() => {
    if (!fileId) return;

    let current = true;

    setLoading(true);
    setError("");
    setListing(null);
    setPreviewId(null);

    getSections(fileId)
      .then((saved) => (saved.sections.length ? saved : readFileIntoSections(fileId)))
      .then((result) => current && setListing(result))
      .catch((failure) => current && setError(messageOf(failure, "Could not read the file into sections.")))
      .finally(() => current && setLoading(false));

    return () => {
      current = false;
    };
  }, [fileId]);

  async function readAgain() {
    if (!window.confirm("Read the file again? Sections already chosen in your chats will be cleared.")) return;

    setLoading(true);
    setError("");

    try {
      setListing(await readFileIntoSections(fileId, true));
      onChange(fileId, []);
      setPreviewId(null);
    } catch (failure) {
      setError(messageOf(failure, "Could not read the file again."));
    } finally {
      setLoading(false);
    }
  }

  async function preview(id: string) {
    setPreviewId(id);
    setPreviewText("Loading…");

    try {
      setPreviewText((await getSectionText(id)).text);
    } catch (failure) {
      setPreviewText(messageOf(failure, "Could not load the section."));
    }
  }

  function toggle(id: string, chars: number, title: string) {
    onChange(fileId, picked.some((item) => item.id === id) ? picked.filter((item) => item.id !== id) : [...picked, { id, chars, title }]);
  }

  const sections = (listing?.sections ?? []).filter(
    (section) =>
      (kind === "all" || section.kind === kind) &&
      `${section.title} ${section.preview}`.toLowerCase().includes(filter.trim().toLowerCase())
  );

  const previewing = listing?.sections.find((section) => section.id === previewId);

  return (
    <div className="surface" style={{ padding: 24, display: "grid", gap: 16, alignContent: "start", minWidth: 0 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, color: "#eef6f8" }}>File sections</h1>
          <p style={{ ...muted, marginTop: 4 }}>
            Choose which parts of a large file go into your chat. Swap them for others at any time.
          </p>
        </div>

        <button className="primary-button" onClick={onBack}>
          {used > 0 ? `Load into chat (${loaded.length})` : "← Back to chat"}
        </button>
      </div>

      {stored.loading && <small style={muted}>Loading your files…</small>}

      {stored.data && files.length === 0 && (
        <small style={muted}>Upload a Word, PDF, Excel, CSV or text file to split it into sections.</small>
      )}

      {files.length > 0 && (
        <select aria-label="File" value={fileId} onChange={(event) => setFileId(event.target.value)} style={{ ...inputStyle, maxWidth: 480 }}>
          {files.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
              {pick[item.id]?.length ? ` (${pick[item.id].length} loaded)` : ""}
            </option>
          ))}
        </select>
      )}

      {/* What the chat is using now */}
      <div style={{ padding: 14, borderRadius: 10, border: "1px solid var(--border)", display: "grid", gap: 8 }}>
        <strong style={{ fontSize: 12 }}>Loaded into this chat</strong>

        {loaded.length === 0 ? (
          <small style={muted}>Nothing chosen. Files are sent to the AI as a whole.</small>
        ) : (
          <>
            {loaded.map((section) => (
              <div key={section.id} style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <span style={{ flex: 1, minWidth: 0, fontSize: 12, overflowWrap: "anywhere" }}>
                  {section.title}
                  <small style={{ ...muted, display: "block" }}>
                    {section.file} · {section.chars.toLocaleString()} characters
                  </small>
                </span>
                <button
                  className="secondary-button"
                  style={{ padding: "4px 10px", fontSize: 11 }}
                  onClick={() =>
                    onChange(section.fileId, (pick[section.fileId] ?? []).filter((item) => item.id !== section.id))
                  }
                >
                  Remove
                </button>
              </div>
            ))}

            {limit > 0 && (
              <div>
                <small style={{ ...muted, color: used > limit ? "#ff8d8d" : undefined }}>
                  Using {used.toLocaleString()} of {limit.toLocaleString()} characters. Only these sections are sent, not
                  the whole file.
                </small>
                <div style={{ height: 6, borderRadius: 3, background: "var(--border)", marginTop: 4 }}>
                  <div
                    style={{
                      height: "100%",
                      borderRadius: 3,
                      width: `${Math.min(100, (used / limit) * 100)}%`,
                      background: used > limit * 0.9 ? "#d6a536" : "#39b9b2",
                    }}
                  />
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}

      {loading && (
        <small style={muted}>Reading {file?.name ?? "the file"}… a large file can take a minute.</small>
      )}

      {/* Small file: shown whole */}
      {!loading && listing && !listing.large && (
        <div style={{ display: "grid", gap: 8 }}>
          <strong style={{ fontSize: 13 }}>
            {file?.name} is small ({listing.total_chars.toLocaleString()} characters)
          </strong>
          <small style={muted}>It is not split. It is analysed as a whole, so there is nothing to choose.</small>
          <pre
            style={{
              margin: 0,
              maxHeight: "55dvh",
              overflow: "auto",
              whiteSpace: "pre-wrap",
              fontSize: 12,
              lineHeight: 1.5,
              padding: 14,
              borderRadius: 10,
              border: "1px solid var(--border)",
            }}
          >
            {listing.whole_text || "No readable text in this file."}
          </pre>
        </div>
      )}

      {/* Large file: pick sections */}
      {!loading && listing && listing.large && (
        <div style={{ display: "grid", gap: 10 }}>
          {listing.note && <small style={muted}>{listing.note}</small>}

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input
              aria-label="Filter sections"
              placeholder="Filter by title or text…"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              style={{ ...inputStyle, flex: 1, minWidth: 180 }}
            />
            <select aria-label="Type" value={kind} onChange={(event) => setKind(event.target.value)} style={inputStyle}>
              <option value="all">All types</option>
              {Object.entries(KINDS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <button className="secondary-button" onClick={readAgain}>
              Read again
            </button>
          </div>

          <small style={muted}>
            {listing.sections.length} sections · {listing.total_chars.toLocaleString()} characters in this file
            {sections.length !== listing.sections.length ? ` · ${sections.length} shown` : ""}
          </small>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 14, alignItems: "start" }}>
            <div style={{ display: "grid", gap: 6, maxHeight: "62dvh", overflowY: "auto", paddingRight: 4 }}>
              {sections.length === 0 && <small style={muted}>No sections match.</small>}

              {sections.map((section) => {
                const isPicked = picked.some((item) => item.id === section.id);
                const imagesOnly = section.kind === "images";
                const fits = used + section.char_count <= limit;

                return (
                  <div
                    key={section.id}
                    style={{
                      padding: "9px 11px",
                      borderRadius: 9,
                      border: `1px solid ${isPicked ? "#39b9b2" : "var(--border)"}`,
                      background: isPicked ? "rgba(59,171,157,.1)" : undefined,
                    }}
                  >
                    <label style={{ display: "flex", gap: 9, alignItems: "flex-start", cursor: imagesOnly ? "default" : "pointer" }}>
                      <input
                        type="checkbox"
                        checked={isPicked}
                        disabled={imagesOnly || (!isPicked && !fits)}
                        onChange={() => toggle(section.id, section.char_count, section.title)}
                        style={{ marginTop: 3 }}
                      />
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <strong style={{ fontSize: 12, overflowWrap: "anywhere" }}>{section.title}</strong>
                        <small style={{ ...muted, display: "block" }}>
                          {KINDS[section.kind] ?? section.kind} · {section.char_count.toLocaleString()} characters
                          {imagesOnly ? " · pictures only, the AI cannot read these" : ""}
                          {!imagesOnly && !isPicked && !fits ? " · does not fit, remove another section first" : ""}
                        </small>
                      </span>
                    </label>

                    <div style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                      <button className="secondary-button" style={{ padding: "4px 10px", fontSize: 11 }} onClick={() => preview(section.id)}>
                        Preview
                      </button>

                      {!imagesOnly && (
                        <button
                          className="secondary-button"
                          style={{ padding: "4px 10px", fontSize: 11 }}
                          disabled={picked.length === 1 && isPicked}
                          onClick={() => onChange(fileId, [{ id: section.id, chars: section.char_count, title: section.title }])}
                        >
                          Use only this one
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div style={{ position: "sticky", top: 0, padding: 14, borderRadius: 10, border: "1px solid var(--border)", minHeight: 160 }}>
              {previewing ? (
                <>
                  <strong style={{ fontSize: 12, overflowWrap: "anywhere" }}>{previewing.title}</strong>
                  <pre style={{ margin: "10px 0 0", maxHeight: "55dvh", overflow: "auto", whiteSpace: "pre-wrap", fontSize: 11.5, lineHeight: 1.5 }}>
                    {previewText}
                  </pre>
                </>
              ) : (
                <small style={muted}>Press Preview on a section to read it here.</small>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
