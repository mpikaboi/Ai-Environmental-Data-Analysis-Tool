"use client";

import { useEffect, useState } from "react";
import {
  getSectionText,
  getSections,
  readFileIntoSections,
  type PickedSection,
  type SectionListing,
} from "../../lib/sections";
import { inputStyle, messageOf, muted } from "./viewKit";

/**
 * Pick which sections of a file go into the chat. The sections are saved with the chat and can
 * be swapped at any time. With none picked, the whole file is sent as before.
 */
export function SectionPicker({
  fileId,
  fileName,
  picked,
  otherChars,
  onChange,
  onClose,
}: {
  fileId: string;
  fileName: string;
  /** Sections of this file the chat uses now. */
  picked: PickedSection[];
  /** Characters already used by sections of the chat's other files. */
  otherChars: number;
  onChange: (picked: PickedSection[]) => void;
  onClose: () => void;
}) {
  const [listing, setListing] = useState<SectionListing | null>(null);
  const [loading, setLoading] = useState(true);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("");
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [previewText, setPreviewText] = useState("");

  useEffect(() => {
    let current = true;

    getSections(fileId)
      .then((result) => current && setListing(result))
      .catch((failure) => current && setError(messageOf(failure, "Could not load the sections.")))
      .finally(() => current && setLoading(false));

    return () => {
      current = false;
    };
  }, [fileId]);

  async function readFile(rebuild: boolean) {
    if (rebuild && !window.confirm("Read the file again? Sections already chosen in your chats will be cleared.")) return;

    setReading(true);
    setError("");

    try {
      setListing(await readFileIntoSections(fileId, rebuild));
      if (rebuild) onChange([]);
    } catch (failure) {
      setError(messageOf(failure, "Could not read the file into sections."));
    } finally {
      setReading(false);
    }
  }

  async function togglePreview(id: string) {
    if (previewId === id) return setPreviewId(null);

    setPreviewId(id);
    setPreviewText("Loading…");

    try {
      setPreviewText((await getSectionText(id)).text);
    } catch (failure) {
      setPreviewText(messageOf(failure, "Could not load the section."));
    }
  }

  const limit = listing?.char_limit ?? 0;
  const used = otherChars + picked.reduce((sum, item) => sum + item.chars, 0);
  const sections = (listing?.sections ?? []).filter((section) =>
    `${section.title} ${section.preview}`.toLowerCase().includes(filter.trim().toLowerCase())
  );

  function toggle(id: string, chars: number, title: string) {
    onChange(
      picked.some((item) => item.id === id)
        ? picked.filter((item) => item.id !== id)
        : [...picked, { id, chars, title }]
    );
  }

  return (
    <div className="surface" style={{ marginTop: 12, padding: 16, display: "grid", gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center" }}>
        <strong style={{ fontSize: 13, overflowWrap: "anywhere" }}>Sections of {fileName}</strong>
        <button className="secondary-button" onClick={onClose}>
          Done
        </button>
      </div>

      <p style={{ ...muted, fontSize: 11, margin: 0 }}>
        Choose the parts you want to analyse. They are saved with this chat and you can swap them at any time. With
        nothing chosen, the whole file is used.
      </p>

      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}

      {loading && <small style={muted}>Loading…</small>}

      {!loading && listing && listing.sections.length === 0 && (
        <div style={{ display: "grid", gap: 8, justifyItems: "start" }}>
          <small style={muted}>This file has not been read into sections yet.</small>
          <button className="primary-button" disabled={reading} onClick={() => readFile(false)}>
            {reading ? "Reading the whole file…" : "Read file into sections"}
          </button>
          {reading && <small style={muted}>Large files can take a minute.</small>}
        </div>
      )}

      {listing && listing.sections.length > 0 && (
        <>
          {listing.note && <small style={muted}>{listing.note}</small>}

          <div>
            <small style={{ ...muted, color: used > limit ? "var(--danger, #ff8d8d)" : undefined }}>
              Using {used.toLocaleString()} of {limit.toLocaleString()} characters ({picked.length} chosen)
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

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input
              aria-label="Filter sections"
              placeholder="Filter by title or text…"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              style={{ ...inputStyle, flex: 1, minWidth: 160 }}
            />
            <button className="secondary-button" disabled={picked.length === 0} onClick={() => onChange([])}>
              Clear choice
            </button>
            <button className="secondary-button" disabled={reading} onClick={() => readFile(true)}>
              {reading ? "Reading…" : "Read again"}
            </button>
          </div>

          <div style={{ display: "grid", gap: 6, maxHeight: 320, overflowY: "auto" }}>
            {sections.length === 0 && <small style={muted}>No sections match.</small>}

            {sections.map((section) => {
              const isPicked = picked.some((item) => item.id === section.id);
              const fits = used + section.char_count <= limit;

              return (
                <div
                  key={section.id}
                  style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid var(--border)" }}
                >
                  <label style={{ display: "flex", gap: 8, alignItems: "flex-start", cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={isPicked}
                      disabled={!isPicked && !fits}
                      onChange={() => toggle(section.id, section.char_count, section.title)}
                      style={{ marginTop: 3 }}
                    />
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <strong style={{ fontSize: 12, overflowWrap: "anywhere" }}>{section.title}</strong>
                      <small style={{ ...muted, display: "block", overflowWrap: "anywhere" }}>
                        {section.kind} · {section.char_count.toLocaleString()} characters
                        {!isPicked && !fits ? " · does not fit, remove another section first" : ""}
                      </small>
                      <small style={{ ...muted, display: "block", overflowWrap: "anywhere" }}>{section.preview}</small>
                    </span>
                  </label>

                  <button
                    className="secondary-button"
                    style={{ marginTop: 6, padding: "4px 10px", fontSize: 11 }}
                    aria-expanded={previewId === section.id}
                    onClick={() => togglePreview(section.id)}
                  >
                    {previewId === section.id ? "Hide preview" : "Preview"}
                  </button>

                  {previewId === section.id && (
                    <pre
                      style={{
                        margin: "8px 0 0",
                        maxHeight: 200,
                        overflow: "auto",
                        whiteSpace: "pre-wrap",
                        fontSize: 11,
                        lineHeight: 1.5,
                      }}
                    >
                      {previewText}
                    </pre>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
