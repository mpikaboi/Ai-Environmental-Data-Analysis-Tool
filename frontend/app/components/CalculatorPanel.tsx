"use client";

import { useEffect, useMemo, useState } from "react";
import { geoFetch, type EvalResult, type Formula } from "../../lib/geoApi";

type Tab = "formula" | "custom";

const card = {
  border: "1px solid var(--border)",
  borderRadius: 12,
  background: "var(--surface)",
  padding: 18,
} as const;

const field = {
  width: "100%",
  padding: "8px 10px",
  borderRadius: 8,
  border: "1px solid var(--border)",
  background: "var(--surface-raised)",
  color: "inherit",
  fontSize: 13,
} as const;

function parseVariables(text: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const part of text.split(",")) {
    const [key, value] = part.split("=").map((s) => s.trim());
    if (!key) continue;
    const n = Number(value);
    if (!Number.isFinite(n)) throw new Error(`Variable "${key}" needs a numeric value.`);
    out[key] = n;
  }
  return out;
}

export function CalculatorPanel() {
  const [formulas, setFormulas] = useState<Formula[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<Tab>("formula");
  const [expression, setExpression] = useState("sqrt(a**2 + b**2)");
  const [customVars, setCustomVars] = useState("a=3, b=4");
  const [result, setResult] = useState<EvalResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    geoFetch<{ formulas: Formula[] }>("/calc/formulas")
      .then(({ formulas }) => {
        setFormulas(formulas);
        if (formulas[0]) selectFormula(formulas[0]);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load formulas."));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function selectFormula(formula: Formula) {
    setSelectedId(formula.id);
    setValues(
      Object.fromEntries(
        formula.inputs.map((i) => [i.name, i.default === null ? "" : String(i.default)]),
      ),
    );
    setResult(null);
    setError("");
  }

  const current = formulas.find((f) => f.id === selectedId);

  const grouped = useMemo(() => {
    const groups: Record<string, Formula[]> = {};
    for (const f of formulas) (groups[f.category] ??= []).push(f);
    return groups;
  }, [formulas]);

  async function calculate() {
    setError("");
    setResult(null);
    setBusy(true);
    try {
      let body: Record<string, unknown>;
      if (tab === "formula") {
        if (!current) throw new Error("Choose a formula first.");
        const numeric: Record<string, number> = {};
        for (const [key, raw] of Object.entries(values)) {
          if (raw.trim() !== "") numeric[key] = Number(raw);
        }
        body = { formula_id: current.id, values: numeric };
      } else {
        body = { expression, values: parseVariables(customVars) };
      }
      const res = await geoFetch<EvalResult>("/calc/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      setResult(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Calculation failed.");
    } finally {
      setBusy(false);
    }
  }

  const tabButton = (value: Tab, label: string) => (
    <button
      type="button"
      onClick={() => setTab(value)}
      aria-pressed={tab === value}
      style={{
        padding: "7px 14px",
        borderRadius: 8,
        border: "1px solid var(--border)",
        cursor: "pointer",
        background: tab === value ? "var(--surface-raised)" : "transparent",
        color: "inherit",
        fontSize: 13,
      }}
    >
      {label}
    </button>
  );

  return (
    <div style={{ display: "grid", gap: 16, maxWidth: 980 }}>
      <div style={{ display: "flex", gap: 8 }}>
        {tabButton("formula", "Formula library")}
        {tabButton("custom", "Custom expression")}
      </div>

      {tab === "formula" ? (
        <div style={{ display: "grid", gridTemplateColumns: "280px 1fr", gap: 16 }}>
          <div style={{ ...card, padding: 10, maxHeight: 560, overflowY: "auto" }}>
            {Object.entries(grouped).map(([category, items]) => (
              <div key={category} style={{ marginBottom: 12 }}>
                <p style={{ fontSize: 11, letterSpacing: 1, opacity: 0.6, margin: "6px 8px" }}>
                  {category.toUpperCase()}
                </p>
                {items.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => selectFormula(f)}
                    style={{
                      display: "block",
                      width: "100%",
                      textAlign: "left",
                      padding: "8px 10px",
                      borderRadius: 8,
                      border: "none",
                      cursor: "pointer",
                      fontSize: 13,
                      background: f.id === selectedId ? "var(--surface-raised)" : "transparent",
                      color: f.id === selectedId ? "var(--accent-text)" : "inherit",
                    }}
                  >
                    {f.name}
                  </button>
                ))}
              </div>
            ))}
          </div>

          {current && (
            <div style={card}>
              <h3 style={{ margin: "0 0 6px", fontSize: 17 }}>{current.name}</h3>
              <p style={{ margin: "0 0 4px", fontSize: 13, opacity: 0.8 }}>{current.description}</p>
              <p style={{ margin: "0 0 16px", fontSize: 12, opacity: 0.55 }}>
                Reference: {current.reference}
              </p>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                {current.inputs.map((input) => (
                  <label key={input.name} style={{ fontSize: 12, display: "grid", gap: 4 }}>
                    <span>
                      {input.label} <span style={{ opacity: 0.6 }}>({input.unit})</span>
                    </span>
                    <input
                      type="number"
                      step="any"
                      value={values[input.name] ?? ""}
                      onChange={(e) => setValues({ ...values, [input.name]: e.target.value })}
                      style={field}
                    />
                    <span style={{ opacity: 0.5 }}>symbol: {input.name}</span>
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div style={{ ...card, display: "grid", gap: 12 }}>
          <label style={{ fontSize: 12, display: "grid", gap: 4 }}>
            Expression (use + - * / ** and sqrt, log, log10, exp, abs, min, max, pi)
            <input value={expression} onChange={(e) => setExpression(e.target.value)} style={field} />
          </label>
          <label style={{ fontSize: 12, display: "grid", gap: 4 }}>
            Variables, comma separated (example: a=3, b=4)
            <input value={customVars} onChange={(e) => setCustomVars(e.target.value)} style={field} />
          </label>
        </div>
      )}

      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <button
          type="button"
          onClick={calculate}
          disabled={busy}
          style={{
            padding: "10px 22px",
            borderRadius: 9,
            border: "none",
            cursor: busy ? "wait" : "pointer",
            fontWeight: 700,
            background: "var(--accent-text)",
            color: "#0a1822",
          }}
        >
          {busy ? "Calculating…" : "Calculate"}
        </button>
        {error && <span role="alert" style={{ color: "#ff8a8a", fontSize: 13 }}>{error}</span>}
      </div>

      {result && (
        <div style={card} aria-live="polite">
          <p style={{ margin: 0, fontSize: 12, opacity: 0.6 }}>{result.output_name}</p>
          <p style={{ margin: "4px 0 10px", fontSize: 30, fontWeight: 700, color: "var(--accent-text)" }}>
            {Number.isFinite(result.result) ? result.result.toPrecision(6) : "—"}{" "}
            <span style={{ fontSize: 16, opacity: 0.7 }}>{result.output_unit}</span>
          </p>
          <p style={{ margin: 0, fontSize: 12, opacity: 0.6, fontFamily: "monospace" }}>
            {result.expression}
          </p>
        </div>
      )}
    </div>
  );
}
