"use client";

const scrollbarCss = `
  :root {
    --sb-thumb: #39b9b2;
    --sb-thumb-hover: #5fd6cf;
    --sb-track: rgba(255, 255, 255, 0.06);
  }
  @media (prefers-color-scheme: light) {
    :root { --sb-thumb: #1f8f89; --sb-thumb-hover: #17736e; --sb-track: rgba(0, 0, 0, 0.06); }
  }
  :root[data-theme="light"] { --sb-thumb: #1f8f89; --sb-thumb-hover: #17736e; --sb-track: rgba(0, 0, 0, 0.06); }
  :root[data-theme="dark"] { --sb-thumb: #39b9b2; --sb-thumb-hover: #5fd6cf; --sb-track: rgba(255, 255, 255, 0.06); }

  /* Firefox */
  * { scrollbar-width: thin; scrollbar-color: var(--sb-thumb) var(--sb-track); }

  /* Chrome, Edge, Safari */
  *::-webkit-scrollbar { width: 6px; height: 6px; }
  *::-webkit-scrollbar-track { background: var(--sb-track); border-radius: 999px; }
  *::-webkit-scrollbar-thumb {
    background: var(--sb-thumb);
    border-radius: 999px;
    border: 2px solid transparent;
    background-clip: padding-box;
    transition: background 0.15s ease;
  }
  *::-webkit-scrollbar-thumb:hover { background: var(--sb-thumb-hover); background-clip: padding-box; }
  *::-webkit-scrollbar-button { display: none; }
  *::-webkit-scrollbar-corner { background: transparent; }
`;

/** Put <ScrollbarTheme /> once on a screen. It restyles every scrollbar on that page. */
export function ScrollbarTheme() {
  return <style>{scrollbarCss}</style>;
}