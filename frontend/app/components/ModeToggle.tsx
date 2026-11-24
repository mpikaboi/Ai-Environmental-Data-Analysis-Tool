"use client";

export type AssistantMode = "chat" | "calculator";

const options: { value: AssistantMode; label: string }[] = [
  { value: "chat", label: "Chat" },
  { value: "calculator", label: "Calculator" },
];

export function ModeToggle({
  mode,
  onChange,
}: {
  mode: AssistantMode;
  onChange: (mode: AssistantMode) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Assistant mode"
      style={{
        display: "inline-flex",
        padding: 3,
        gap: 3,
        borderRadius: 999,
        border: "1px solid var(--border)",
        background: "var(--surface)",
      }}
    >
      {options.map((opt) => {
        const active = mode === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            style={{
              padding: "6px 14px",
              borderRadius: 999,
              border: "none",
              cursor: "pointer",
              fontSize: 12,
              fontWeight: 600,
              background: active ? "var(--accent-text)" : "transparent",
              color: active ? "#0a1822" : "var(--text, #cfe3e8)",
              transition: "background 0.15s",
            }}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
