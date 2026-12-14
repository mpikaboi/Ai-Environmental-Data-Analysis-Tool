"use client";

import type { CSSProperties } from "react";

export type RadLine = { id: number; expression: string; result: string; note?: string; error?: boolean };

const radCss = `
  .rad { --rad-screen: #05141b; --rad-answer: #6ff5e6; --rad-frame: rgba(57, 185, 178, 0.45); --rad-dim: #5d8f95; }
  @media (prefers-color-scheme: light) {
    .rad { --rad-answer: #5ee6d8; --rad-frame: rgba(31, 143, 137, 0.6); }
  }
  :root[data-theme="light"] .rad { --rad-answer: #5ee6d8; --rad-frame: rgba(31, 143, 137, 0.6); }
  :root[data-theme="dark"] .rad { --rad-answer: #6ff5e6; --rad-frame: rgba(57, 185, 178, 0.45); }
  .rad-answer { color: var(--rad-answer); font-weight: 700; text-shadow: 0 0 8px rgba(111, 245, 230, 0.35); }
  .rad-cursor {
    display: inline-block; width: 7px; height: 12px; background: var(--rad-answer);
    vertical-align: middle; animation: rad-blink 1s steps(2, start) infinite;
  }
  @keyframes rad-blink { to { visibility: hidden; } }
`;

/**
 * R.A.D. (Rapid Answer Display): a small, centred terminal panel. The screen is only as wide
 * as its text, so the frame ends just after the blinking cursor. It stays dark in both themes;
 * the answers use the theme's accent colour.
 */
export function RapidAnswerDisplay({
  lines,
  busy,
  onClear,
}: {
  lines: RadLine[];
  busy: boolean;
  onClear: () => void;
}) {
  return (
    <section aria-label="R.A.D. Rapid Answer Display" className="rad" style={wrap}>
      <style>{radCss}</style>

      <div style={panel}>
        <header style={header}>
          <span style={subtitle}>       Rapid Answer Display</span>
          {lines.length > 0 && (
            <button type="button" onClick={onClear} style={clearButton}>
              clear
            </button>
          )}
        </header>

        <div role="log" aria-live="polite" style={screen}>
          {lines.map((line) => (
            <div key={line.id} style={{ marginBottom: 6 }}>
              <div style={dim}>
                {"› "}
                {line.expression}
              </div>
              <div style={{ fontSize: 14, lineHeight: 1.4 }}>
                {line.error ? (
                  <span style={{ color: "#ff8a80" }}>{line.result}</span>
                ) : (
                  <>
                    <span style={{ color: "var(--rad-dim)" }}>= </span>
                    <span className="rad-answer">{line.result}</span>
                  </>
                )}
              </div>
              {line.note && <div style={dim}>{line.note}</div>}
            </div>
          ))}

          {busy && <div style={dim}>calculating…</div>}

          {/* The blinking cursor always sits at the end, and the screen ends right after it. */}
          <div style={dim}>
            {"› "}
            {lines.length === 0 ? "ready " : ""}
            <span className="rad-cursor" />
          </div>
        </div>
      </div>
    </section>
  );
}

const wrap: CSSProperties = {
  display: "flex",
  justifyContent: "center",
  minWidth: 0,
};

const panel: CSSProperties = {
  display: "grid",
  gap: 4,
  width: "fit-content",
  maxWidth: "100%",
};

const header: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  position: "relative",
  gap: 8,
  color: "var(--fg, inherit)",
};


const badge: CSSProperties = {
  padding: "1px 6px",
  borderRadius: 4,
  border: "1px solid var(--rad-frame)",
  color: "var(--rad-answer)",
  fontFamily: "ui-monospace, Consolas, monospace",
  fontSize: 10,
  fontWeight: 700,
  letterSpacing: "0.08em",
};

const subtitle: CSSProperties = {
  fontSize: 11,
  opacity: 0.75,
};

const clearButton: CSSProperties = {
  position: "absolute",
  right: 0,
  background: "none",
  border: "none",
  color: "inherit",
  opacity: 0.7,
  cursor: "pointer",
  fontSize: 11,
  textDecoration: "underline",
  padding: 0,
};
const screen: CSSProperties = {
  width: "fit-content",
  minWidth: 240,
  maxWidth: "100%",
  maxHeight: 150,
  overflowY: "auto",
  padding: "8px 10px",
  borderRadius: 8,
  border: "1px solid var(--rad-frame)",
  background: `repeating-linear-gradient(0deg, rgba(255, 255, 255, 0.03) 0 1px, transparent 1px 3px), var(--rad-screen)`,
  boxShadow: "inset 0 0 14px rgba(0, 0, 0, 0.65)",
  color: "#cfe9ec",
  fontFamily: "ui-monospace, Consolas, 'Courier New', monospace",
  fontSize: 12,
};

const dim: CSSProperties = {
  color: "var(--rad-dim)",
  fontSize: 11,
  whiteSpace: "pre-wrap",
  wordBreak: "break-word",
};