"use client";

import { useEffect, useRef } from "react";

/** The five actions in the right-click menu. Each one opens its own dialog. */
export const CELL_MENU_ITEMS = [
  { id: "stats", label: "Statistics for selection" },
  { id: "calculate", label: "Calculate a column" },
  { id: "convert", label: "Convert units or coordinates" },
  { id: "flag", label: "Flag and check values" },
  { id: "export", label: "Copy, export or send to chat" },
];

const ITEM_HEIGHT = 34;
const MENU_WIDTH = 270;

/**
 * App-styled right-click menu. Colours follow the light or dark theme: the system setting by
 * default, and data-theme="light" or "dark" on <html> overrides it.
 */
export function ContextMenu({
  x,
  y,
  onPick,
  onClose,
}: {
  x: number;
  y: number;
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onClose, true);
    window.addEventListener("resize", onClose);

    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onClose, true);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose]);

  const left = Math.max(4, Math.min(x, window.innerWidth - MENU_WIDTH - 8));
  const top = Math.max(4, Math.min(y, window.innerHeight - CELL_MENU_ITEMS.length * ITEM_HEIGHT - 16));

  return (
    <>
      <style>{`
        .ctx-menu { --ctx-bg: #0f1d24; --ctx-fg: #eef6f8; --ctx-hover: rgba(57, 185, 178, 0.22); --ctx-border: rgba(255, 255, 255, 0.14); }
        @media (prefers-color-scheme: light) {
          .ctx-menu { --ctx-bg: #ffffff; --ctx-fg: #0f1d24; --ctx-hover: rgba(57, 185, 178, 0.18); --ctx-border: rgba(0, 0, 0, 0.14); }
        }
        :root[data-theme="light"] .ctx-menu { --ctx-bg: #ffffff; --ctx-fg: #0f1d24; --ctx-hover: rgba(57, 185, 178, 0.18); --ctx-border: rgba(0, 0, 0, 0.14); }
        :root[data-theme="dark"] .ctx-menu { --ctx-bg: #0f1d24; --ctx-fg: #eef6f8; --ctx-hover: rgba(57, 185, 178, 0.22); --ctx-border: rgba(255, 255, 255, 0.14); }
        .ctx-item:hover, .ctx-item:focus-visible { background: var(--ctx-hover); outline: none; }
      `}</style>

      <div
        ref={ref}
        role="menu"
        className="ctx-menu"
        style={{
          position: "fixed",
          left,
          top,
          zIndex: 1000,
          width: MENU_WIDTH,
          padding: 4,
          borderRadius: 8,
          border: "1px solid var(--ctx-border)",
          background: "var(--ctx-bg)",
          color: "var(--ctx-fg)",
          boxShadow: "0 8px 24px rgba(0, 0, 0, 0.35)",
          fontSize: 13,
        }}
      >
        {CELL_MENU_ITEMS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            className="ctx-item"
            onClick={() => onPick(item.id)}
            style={{
              display: "block",
              width: "100%",
              height: ITEM_HEIGHT,
              padding: "0 12px",
              textAlign: "left",
              background: "none",
              border: "none",
              borderRadius: 6,
              color: "inherit",
              cursor: "pointer",
              font: "inherit",
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
    </>
  );
}