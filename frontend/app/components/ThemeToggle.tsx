"use client";

import { useSyncExternalStore } from "react";

type Theme = "dark" | "light";

const STORAGE_KEY = "insightai-theme";

function subscribe(onChange: () => void) {
  // <html data-theme> is the source of truth; watch it so every toggle stays in sync
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
  return () => observer.disconnect();
}

function getSnapshot(): Theme {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

// Server and first hydration render use dark (the default), then React syncs
// to the saved theme without a hydration mismatch.
function getServerSnapshot(): Theme {
  return "dark";
}

export function ThemeToggle({ floating = false }: { floating?: boolean }) {
  const theme = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const isLight = theme === "light";

  function toggle() {
    const next: Theme = isLight ? "dark" : "light";
    const root = document.documentElement;

    // brief cross-fade so the switch feels smooth; skipped for reduced motion
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      root.classList.add("theme-fade");
      window.setTimeout(() => root.classList.remove("theme-fade"), 350);
    }

    root.dataset.theme = next;
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* storage can be blocked; the theme still changes for this session */
    }
  }

  const label = isLight ? "Switch to dark theme" : "Switch to light theme";

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isLight}
      aria-label={label}
      title={label}
      className={`theme-toggle${floating ? " theme-toggle-floating" : ""}`}
      onClick={toggle}
    >
      <span className="theme-toggle-icon theme-toggle-moon" aria-hidden="true">☾</span>
      <span className="theme-toggle-icon theme-toggle-sun" aria-hidden="true">☀</span>
      <span className="theme-toggle-knob" aria-hidden="true" />
    </button>
  );
}
