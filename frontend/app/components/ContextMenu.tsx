"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";

export type MenuChild = { id: string; label: string };

export type MenuEntry =
  | { kind: "item"; id: string; label: string }
  | { kind: "heading"; label: string }
  | { kind: "divider" }
  | { kind: "submenu"; label: string; children: MenuChild[] };

const ITEM_HEIGHT = 34;
const HEADING_HEIGHT = 28;
const DIVIDER_HEIGHT = 9;
const MENU_WIDTH = 280;
const FLYOUT_WIDTH = 270;

type OpenFlyout = { index: number; top: number; left: number };

/**
 * App-styled right-click menu. Entries marked "submenu" open a flyout panel beside the menu,
 * like Excel's submenus. Colours follow the light or dark theme: the system setting by
 * default, and data-theme="light" or "dark" on <html> overrides it.
 */
export function ContextMenu({
  x,
  y,
  entries,
  onPick,
  onClose,
}: {
  x: number;
  y: number;
  entries: MenuEntry[];
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const flyoutRef = useRef<HTMLDivElement>(null);
  const [flyout, setFlyout] = useState<OpenFlyout | null>(null);

  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (ref.current?.contains(target) || flyoutRef.current?.contains(target)) return;
      onClose();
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

  const height = entries.reduce(
    (total, entry) =>
      total +
      (entry.kind === "item" || entry.kind === "submenu"
        ? ITEM_HEIGHT
        : entry.kind === "heading"
          ? HEADING_HEIGHT
          : DIVIDER_HEIGHT),
    8,
  );

  const left = Math.max(4, Math.min(x, window.innerWidth - MENU_WIDTH - 8));
  const top = Math.max(4, Math.min(y, window.innerHeight - Math.min(height, window.innerHeight - 8) - 8));

  /** Opens the flyout beside the item. It goes to the left if there is no room on the right. */
  function openFlyout(index: number, element: HTMLElement) {
    const entry = entries[index];
    if (entry?.kind !== "submenu") return;

    const rect = element.getBoundingClientRect();
    const fitsRight = rect.right + FLYOUT_WIDTH + 8 <= window.innerWidth;
    const flyoutHeight = entry.children.length * ITEM_HEIGHT + 8;

    setFlyout({
      index,
      left: fitsRight ? rect.right + 2 : Math.max(4, rect.left - FLYOUT_WIDTH - 2),
      top: Math.max(4, Math.min(rect.top, window.innerHeight - flyoutHeight - 8)),
    });
  }

  const openEntry = flyout !== null ? entries[flyout.index] : undefined;

  return (
    <>
      <style>{`
        .ctx-menu { --ctx-bg: #0f1d24; --ctx-fg: #eef6f8; --ctx-accent: #39b9b2; --ctx-hover: rgba(57, 185, 178, 0.22); --ctx-border: rgba(255, 255, 255, 0.14); }
        @media (prefers-color-scheme: light) {
          .ctx-menu { --ctx-bg: #ffffff; --ctx-fg: #0f1d24; --ctx-accent: #1f8f89; --ctx-hover: rgba(57, 185, 178, 0.18); --ctx-border: rgba(0, 0, 0, 0.14); }
        }
        :root[data-theme="light"] .ctx-menu { --ctx-bg: #ffffff; --ctx-fg: #0f1d24; --ctx-accent: #1f8f89; --ctx-hover: rgba(57, 185, 178, 0.18); --ctx-border: rgba(0, 0, 0, 0.14); }
        :root[data-theme="dark"] .ctx-menu { --ctx-bg: #0f1d24; --ctx-fg: #eef6f8; --ctx-accent: #39b9b2; --ctx-hover: rgba(57, 185, 178, 0.22); --ctx-border: rgba(255, 255, 255, 0.14); }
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
          maxHeight: "calc(100dvh - 16px)",
          overflowY: "auto",
          padding: 4,
          borderRadius: 8,
          border: "1px solid var(--ctx-border)",
          background: "var(--ctx-bg)",
          color: "var(--ctx-fg)",
          boxShadow: "0 8px 24px rgba(0, 0, 0, 0.35)",
          fontSize: 13,
        }}
      >
        {entries.map((entry, index) => {
          if (entry.kind === "divider") {
            return (
              <div
                key={`divider-${index}`}
                role="separator"
                style={{ height: 1, margin: "4px 6px", background: "var(--ctx-border)" }}
              />
            );
          }

          if (entry.kind === "heading") {
            return (
              <div
                key={`heading-${index}`}
                style={{
                  height: HEADING_HEIGHT,
                  padding: "0 12px",
                  display: "flex",
                  alignItems: "center",
                  fontSize: 11,
                  fontWeight: 700,
                  letterSpacing: "0.06em",
                  textTransform: "uppercase",
                  color: "var(--ctx-accent)",
                }}
              >
                {entry.label}
              </div>
            );
          }

          if (entry.kind === "submenu") {
            return (
              <button
                key={`sub-${index}`}
                type="button"
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={flyout?.index === index}
                className="ctx-item"
                onMouseEnter={(event) => openFlyout(index, event.currentTarget)}
                onClick={(event) => openFlyout(index, event.currentTarget)}
                style={{ ...itemStyle, display: "flex", alignItems: "center", justifyContent: "space-between" }}
              >
                <span>{entry.label}</span>
                <span aria-hidden="true" style={{ opacity: 0.7 }}>
                  ›
                </span>
              </button>
            );
          }

          return (
            <button
              key={entry.id}
              type="button"
              role="menuitem"
              className="ctx-item"
              onMouseEnter={() => setFlyout(null)}
              onClick={() => onPick(entry.id)}
              style={itemStyle}
            >
              {entry.label}
            </button>
          );
        })}
      </div>

      {flyout !== null && openEntry?.kind === "submenu" && (
        <div
          ref={flyoutRef}
          role="menu"
          className="ctx-menu"
          style={{
            position: "fixed",
            left: flyout.left,
            top: flyout.top,
            zIndex: 1001,
            width: FLYOUT_WIDTH,
            padding: 4,
            borderRadius: 8,
            border: "1px solid var(--ctx-border)",
            background: "var(--ctx-bg)",
            color: "var(--ctx-fg)",
            boxShadow: "0 8px 24px rgba(0, 0, 0, 0.35)",
            fontSize: 13,
          }}
        >
          {openEntry.children.map((child) => (
            <button
              key={child.id}
              type="button"
              role="menuitem"
              className="ctx-item"
              onClick={() => onPick(child.id)}
              style={itemStyle}
            >
              {child.label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

const itemStyle: CSSProperties = {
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
};