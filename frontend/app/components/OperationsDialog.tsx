"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { ColumnChecklist } from "./ColumnChecklist";
import { inputStyle, messageOf, muted } from "./viewKit";
import type { Selection } from "./SelectableTable";
import {
  applyOperation,
  describeOperation,
  getSelectionStats,
  type FlagRule,
  type OperationStep,
  type SelectionStats,
} from "../../lib/operations";

export type ActionId = "stats" | "calculate" | "convert" | "flag" | "export";

type Operator = "+" | "-" | "*" | "/";
type CalcKind = "arithmetic" | "running" | "charge" | "hardness";

const TITLES: Record<ActionId, string> = {
  stats: "Statistics for the selection",
  calculate: "Calculate a column",
  convert: "Convert units or coordinates",
  flag: "Flag and check values",
  export: "Copy, export or send to chat",
};

const PRESETS: { id: string; label: string; name: string; factor: number; offset: number }[] = [
  { id: "m_ft", label: "Metres to feet (× 3.28084)", name: "ft", factor: 3.28084, offset: 0 },
  { id: "ft_m", label: "Feet to metres (× 0.3048)", name: "m", factor: 0.3048, offset: 0 },
  { id: "lps_m3d", label: "Litres per second to cubic metres per day (× 86.4)", name: "m³/day", factor: 86.4, offset: 0 },
  { id: "mgl_ugl", label: "mg/L to µg/L (× 1000)", name: "µg/L", factor: 1000, offset: 0 },
  { id: "c_f", label: "Degrees Celsius to Fahrenheit (× 1.8 + 32)", name: "°F", factor: 1.8, offset: 32 },
  { id: "ec_tds", label: "Electrical conductivity to TDS (× 0.64, confirm with your lab)", name: "TDS mg/L", factor: 0.64, offset: 0 },
  { id: "custom", label: "Custom factor and offset", name: "converted", factor: 1, offset: 0 },
  { id: "utm", label: "Latitude and longitude to UTM (Easting and Northing)", name: "UTM", factor: 1, offset: 0 },
];

const FLAG_RULES: { value: FlagRule; label: string }[] = [
  { value: "range", label: "Outside a range (minimum and/or maximum)" },
  { value: "outlier", label: "Statistical outliers (IQR rule)" },
  { value: "guideline", label: "Above or below a guideline limit" },
  { value: "duplicate", label: "Duplicate values" },
  { value: "zambia_bounds", label: "Coordinates outside Zambia" },
  { value: "date_order", label: "Dates out of order or with large gaps" },
];

const findColumn = (columns: string[], pattern: RegExp) => columns.find((name) => pattern.test(name)) ?? "";

/** A number from a text box, or undefined when it is blank or not a number. */
const parseNumber = (text: string): number | undefined => {
  if (text.trim() === "") return undefined;
  const value = Number(text);
  return Number.isFinite(value) ? value : undefined;
};

const rowStyle: CSSProperties = { display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" };

const overlayStyle: CSSProperties = {
  position: "fixed",
  inset: 0,
  zIndex: 1100,
  background: "rgba(0, 0, 0, 0.45)",
  display: "grid",
  placeItems: "center",
  padding: 16,
};

const panelStyle: CSSProperties = {
  width: "min(680px, 94vw)",
  maxHeight: "88dvh",
  overflow: "auto",
  display: "grid",
  gap: 12,
  padding: 20,
  borderRadius: 12,
  border: "1px solid var(--ops-border)",
  background: "var(--ops-bg)",
  color: "var(--ops-fg)",
  boxShadow: "0 12px 32px rgba(0, 0, 0, 0.4)",
};

const formulaStyle: CSSProperties = {
  padding: "8px 12px",
  borderRadius: 8,
  border: "1px solid var(--ops-border)",
  fontSize: 12,
  fontFamily: "ui-monospace, Consolas, monospace",
};

const themeCss = `
  .ops-dialog { --ops-bg: #0f1d24; --ops-fg: #eef6f8; --ops-border: rgba(255, 255, 255, 0.14); }
  @media (prefers-color-scheme: light) {
    .ops-dialog { --ops-bg: #ffffff; --ops-fg: #0f1d24; --ops-border: rgba(0, 0, 0, 0.14); }
  }
  :root[data-theme="light"] .ops-dialog { --ops-bg: #ffffff; --ops-fg: #0f1d24; --ops-border: rgba(0, 0, 0, 0.14); }
  :root[data-theme="dark"] .ops-dialog { --ops-bg: #0f1d24; --ops-fg: #eef6f8; --ops-border: rgba(255, 255, 255, 0.14); }
`;

export function OperationsDialog({
  actionId,
  selection,
  fileId,
  sheet,
  columns,
  onClose,
  onApplied,
  onExportView,
  onSendToChat,
}: {
  actionId: ActionId;
  selection: Selection;
  fileId: string;
  sheet: string;
  columns: string[];
  onClose: () => void;
  onApplied: () => void;
  onExportView: () => void;
  onSendToChat: () => void;
}) {
  const selected = selection.columns;
  const first = selected[0] ?? columns[0] ?? "";

  const [stats, setStats] = useState<SelectionStats | null>(null);
  const [statsError, setStatsError] = useState("");

  // Calculate a column
  const [calcKind, setCalcKind] = useState<CalcKind>("arithmetic");
  const [aColumn, setAColumn] = useState(first);
  const [operator, setOperator] = useState<Operator>("-");
  const [operandMode, setOperandMode] = useState<"column" | "constant">("column");
  const [bColumn, setBColumn] = useState(selected[1] ?? "");
  const [constant, setConstant] = useState("");
  const [method, setMethod] = useState<"cumulative" | "rolling_mean">("cumulative");
  const [windowSize, setWindowSize] = useState("3");
  const [cations, setCations] = useState<string[]>([]);
  const [anions, setAnions] = useState<string[]>([]);
  const [calcium, setCalcium] = useState("");
  const [magnesium, setMagnesium] = useState("");

  // Convert units or coordinates
  const [presetId, setPresetId] = useState("m_ft");
  const [convColumn, setConvColumn] = useState(first);
  const [customFactor, setCustomFactor] = useState("1");
  const [customOffset, setCustomOffset] = useState("0");
  const [latColumn, setLatColumn] = useState(findColumn(columns, /lat/i));
  const [lonColumn, setLonColumn] = useState(findColumn(columns, /lon|lng|long/i));
  const [zone, setZone] = useState("35");
  const [hemisphere, setHemisphere] = useState<"north" | "south">("south");

  // Flag and check values
  const [rule, setRule] = useState<FlagRule>("range");
  const [flagColumn, setFlagColumn] = useState(first);
  const [minValue, setMinValue] = useState("");
  const [maxValue, setMaxValue] = useState("");
  const [k, setK] = useState("1.5");
  const [limit, setLimit] = useState("");
  const [direction, setDirection] = useState<"above" | "below">("above");
  const [maxGap, setMaxGap] = useState("31");

  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  // Statistics are calculated by Python when the dialog opens for them.
  useEffect(() => {
    if (actionId !== "stats") return;

    let current = true;

    getSelectionStats(selection.values)
      .then((result) => {
        if (current) setStats(result);
      })
      .catch((failure) => {
        if (current) setStatsError(messageOf(failure, "Could not calculate the statistics."));
      });

    return () => {
      current = false;
    };
  }, [actionId, selection.values]);

  // Escape closes the dialog.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  /** The step described by the current fields, or null while a required field is empty. */
  function buildStep(): OperationStep | null {
    const name = newName.trim() || undefined;

    if (actionId === "calculate") {
      if (calcKind === "arithmetic") {
        if (!aColumn) return null;

        if (operandMode === "column") {
          if (!bColumn) return null;
          return { op: "calculate", column: aColumn, operator, other_column: bColumn, new_column: name };
        }

        const value = parseNumber(constant);
        if (value === undefined) return null;
        return { op: "calculate", column: aColumn, operator, constant: value, new_column: name };
      }

      if (calcKind === "running") {
        if (!aColumn) return null;
        if (method === "cumulative") return { op: "running", column: aColumn, method, new_column: name };

        const window = parseNumber(windowSize);
        if (window === undefined) return null;
        return { op: "running", column: aColumn, method, window, new_column: name };
      }

      if (calcKind === "charge") {
        return cations.length && anions.length ? { op: "charge_balance", cations, anions, new_column: name } : null;
      }

      return calcium && magnesium ? { op: "hardness", calcium, magnesium, new_column: name } : null;
    }

    if (actionId === "convert") {
      if (presetId === "utm") {
        const zoneNumber = parseNumber(zone);
        if (!latColumn || !lonColumn || zoneNumber === undefined) return null;
        return { op: "to_utm", latitude: latColumn, longitude: lonColumn, hemisphere, zone: zoneNumber };
      }

      const preset = PRESETS.find((item) => item.id === presetId) ?? PRESETS[0];
      if (!convColumn) return null;

      const factor = presetId === "custom" ? parseNumber(customFactor) : preset.factor;
      const offset = presetId === "custom" ? (parseNumber(customOffset) ?? 0) : preset.offset;
      if (factor === undefined) return null;

      return {
        op: "convert_units",
        column: convColumn,
        factor,
        offset,
        new_column: name ?? `${convColumn} (${preset.name})`,
      };
    }

    if (actionId === "flag") {
      if (rule === "zambia_bounds") {
        if (!lonColumn || !latColumn) return null;
        return {
          op: "flag",
          rule,
          longitude_column: lonColumn,
          latitude_column: latColumn,
          new_column: name ?? "Flag: outside Zambia",
        };
      }

      if (!flagColumn) return null;

      const base = {
        op: "flag" as const,
        rule,
        column: flagColumn,
        new_column: name ?? `Flag: ${rule.replace("_", " ")} ${flagColumn}`,
      };

      if (rule === "range") {
        const min = parseNumber(minValue);
        const max = parseNumber(maxValue);
        if (min === undefined && max === undefined) return null;
        return { ...base, min, max };
      }

      if (rule === "outlier") return { ...base, k: parseNumber(k) ?? 1.5 };

      if (rule === "guideline") {
        const guideline = parseNumber(limit);
        return guideline === undefined ? null : { ...base, limit: guideline, direction };
      }

      if (rule === "date_order") return { ...base, max_gap_days: parseNumber(maxGap) ?? 31 };

      return base;
    }

    return null;
  }

  const step = buildStep();
  const formula = step ? describeOperation(step) : "";

  async function apply() {
    if (!step) return;

    setBusy(true);
    setError("");
    setDone("");

    try {
      await applyOperation(fileId, sheet, step);
      setDone(`Applied: ${formula}. The original file is unchanged.`);
      onApplied();
    } catch (failure) {
      setError(messageOf(failure, "Could not apply that operation."));
    } finally {
      setBusy(false);
    }
  }

  async function copySelection() {
    const lines = [
      selection.columns.join("\t"),
      ...selection.values.map((row) => row.map((value) => (value === null || value === undefined ? "" : String(value))).join("\t")),
    ];

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setDone(`Copied ${selection.values.length * selection.columns.length} cells with their headings.`);
    } catch {
      setError("The browser blocked clipboard access. Allow clipboard access for this site and try again.");
    }
  }

  function columnSelect(value: string, onChange: (next: string) => void, options: string[], placeholder = "Choose a column…") {
    return (
      <select value={value} onChange={(event) => onChange(event.target.value)} style={inputStyle}>
        <option value="">{placeholder}</option>
        {options.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
    );
  }

  const isCalculation = actionId === "calculate" || actionId === "convert" || actionId === "flag";

  return (
    <div style={overlayStyle} onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <style>{themeCss}</style>

      <div className="ops-dialog" role="dialog" aria-label={TITLES[actionId]} style={panelStyle}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <div>
            <strong style={{ fontSize: 15 }}>{TITLES[actionId]}</strong>
            <div>
              <small style={muted}>Selection {selection.label} · {selection.columns.length} column(s), {selection.values.length} row(s)</small>
            </div>
          </div>
          <button className="secondary-button" type="button" onClick={onClose} style={{ padding: "4px 10px" }}>
            Close
          </button>
        </div>

        {/* ------------------------------------------------------------ Statistics */}

        {actionId === "stats" && (
          <>
            {statsError && (
              <div className="inline-error" role="alert">
                {statsError}
              </div>
            )}
            {!stats && !statsError && <small style={muted}>Calculating…</small>}
            {stats && <StatsView stats={stats} />}
            <small style={muted}>Calculated by Python for the selected cells. Nothing is saved.</small>
          </>
        )}

        {/* ------------------------------------------------------------ Calculate */}

        {actionId === "calculate" && (
          <>
            <div style={rowStyle}>
              <select value={calcKind} onChange={(event) => setCalcKind(event.target.value as CalcKind)} style={inputStyle}>
                <option value="arithmetic">Arithmetic: column with a column or number</option>
                <option value="running">Running total or rolling mean</option>
                <option value="charge">Charge balance error (cations and anions)</option>
                <option value="hardness">Hardness from calcium and magnesium</option>
              </select>
            </div>

            {calcKind === "arithmetic" && (
              <div style={rowStyle}>
                {columnSelect(aColumn, setAColumn, columns)}
                <select value={operator} onChange={(event) => setOperator(event.target.value as Operator)} style={inputStyle}>
                  <option value="+">+</option>
                  <option value="-">−</option>
                  <option value="*">×</option>
                  <option value="/">÷</option>
                </select>
                <select value={operandMode} onChange={(event) => setOperandMode(event.target.value as "column" | "constant")} style={inputStyle}>
                  <option value="column">another column</option>
                  <option value="constant">a number</option>
                </select>
                {operandMode === "column" ? (
                  columnSelect(bColumn, setBColumn, columns)
                ) : (
                  <input placeholder="Number" value={constant} onChange={(event) => setConstant(event.target.value)} style={inputStyle} />
                )}
              </div>
            )}

            {calcKind === "running" && (
              <div style={rowStyle}>
                {columnSelect(aColumn, setAColumn, columns)}
                <select value={method} onChange={(event) => setMethod(event.target.value as "cumulative" | "rolling_mean")} style={inputStyle}>
                  <option value="cumulative">Running total</option>
                  <option value="rolling_mean">Rolling mean</option>
                </select>
                {method === "rolling_mean" && (
                  <input
                    aria-label="Window in rows"
                    placeholder="Rows"
                    value={windowSize}
                    onChange={(event) => setWindowSize(event.target.value)}
                    style={{ ...inputStyle, width: 90 }}
                  />
                )}
              </div>
            )}

            {calcKind === "charge" && (
              <>
                <small style={muted}>Cations and anions in meq/L. A row needs a value in every chosen column.</small>
                <ColumnChecklist columns={columns} selected={cations} onChange={setCations} />
                <small style={muted}>Anions</small>
                <ColumnChecklist columns={columns} selected={anions} onChange={setAnions} />
              </>
            )}

            {calcKind === "hardness" && (
              <div style={rowStyle}>
                {columnSelect(calcium, setCalcium, columns, "Calcium (mg/L)…")}
                {columnSelect(magnesium, setMagnesium, columns, "Magnesium (mg/L)…")}
              </div>
            )}

            <div style={rowStyle}>
              <input placeholder="New column name (optional)" value={newName} onChange={(event) => setNewName(event.target.value)} style={inputStyle} />
            </div>
          </>
        )}

        {/* ------------------------------------------------------------ Convert */}

        {actionId === "convert" && (
          <>
            <div style={rowStyle}>
              <select value={presetId} onChange={(event) => setPresetId(event.target.value)} style={{ ...inputStyle, maxWidth: "100%" }}>
                {PRESETS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>

            {presetId === "utm" ? (
              <div style={rowStyle}>
                {columnSelect(latColumn, setLatColumn, columns, "Latitude column…")}
                {columnSelect(lonColumn, setLonColumn, columns, "Longitude column…")}
                <input aria-label="UTM zone" value={zone} onChange={(event) => setZone(event.target.value)} style={{ ...inputStyle, width: 80 }} />
                <select value={hemisphere} onChange={(event) => setHemisphere(event.target.value as "north" | "south")} style={inputStyle}>
                  <option value="south">South</option>
                  <option value="north">North</option>
                </select>
              </div>
            ) : (
              <div style={rowStyle}>
                {columnSelect(convColumn, setConvColumn, columns)}
                {presetId === "custom" && (
                  <>
                    <input aria-label="Factor" placeholder="Factor" value={customFactor} onChange={(event) => setCustomFactor(event.target.value)} style={{ ...inputStyle, width: 110 }} />
                    <input aria-label="Offset" placeholder="Offset" value={customOffset} onChange={(event) => setCustomOffset(event.target.value)} style={{ ...inputStyle, width: 110 }} />
                  </>
                )}
              </div>
            )}

            {presetId !== "utm" && (
              <div style={rowStyle}>
                <input placeholder="New column name (optional)" value={newName} onChange={(event) => setNewName(event.target.value)} style={inputStyle} />
              </div>
            )}
          </>
        )}

        {/* ------------------------------------------------------------ Flag */}

        {actionId === "flag" && (
          <>
            <div style={rowStyle}>
              <select value={rule} onChange={(event) => setRule(event.target.value as FlagRule)} style={{ ...inputStyle, maxWidth: "100%" }}>
                {FLAG_RULES.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>

            {rule === "zambia_bounds" ? (
              <div style={rowStyle}>
                {columnSelect(lonColumn, setLonColumn, columns, "Longitude column…")}
                {columnSelect(latColumn, setLatColumn, columns, "Latitude column…")}
              </div>
            ) : (
              <div style={rowStyle}>
                {columnSelect(flagColumn, setFlagColumn, columns)}

                {rule === "range" && (
                  <>
                    <input aria-label="Minimum" placeholder="Minimum" value={minValue} onChange={(event) => setMinValue(event.target.value)} style={{ ...inputStyle, width: 110 }} />
                    <input aria-label="Maximum" placeholder="Maximum" value={maxValue} onChange={(event) => setMaxValue(event.target.value)} style={{ ...inputStyle, width: 110 }} />
                  </>
                )}

                {rule === "outlier" && (
                  <input aria-label="IQR multiplier" placeholder="k (1.5)" value={k} onChange={(event) => setK(event.target.value)} style={{ ...inputStyle, width: 110 }} />
                )}

                {rule === "guideline" && (
                  <>
                    <select value={direction} onChange={(event) => setDirection(event.target.value as "above" | "below")} style={inputStyle}>
                      <option value="above">above</option>
                      <option value="below">below</option>
                    </select>
                    <input aria-label="Guideline limit" placeholder="Limit" value={limit} onChange={(event) => setLimit(event.target.value)} style={{ ...inputStyle, width: 110 }} />
                  </>
                )}

                {rule === "date_order" && (
                  <input aria-label="Largest allowed gap in days" placeholder="Max gap (days)" value={maxGap} onChange={(event) => setMaxGap(event.target.value)} style={{ ...inputStyle, width: 160 }} />
                )}
              </div>
            )}

            <div style={rowStyle}>
              <input placeholder="Flag column name (optional)" value={newName} onChange={(event) => setNewName(event.target.value)} style={inputStyle} />
            </div>
            <small style={muted}>Flagged rows are marked "Check". No row is removed.</small>
          </>
        )}

        {/* ------------------------------------------------------------ Export */}

        {actionId === "export" && (
          <div style={{ display: "grid", gap: 8 }}>
            <button className="primary-button" type="button" onClick={copySelection}>
              Copy the selection with headings
            </button>
            <button
              className="secondary-button"
              type="button"
              onClick={() => {
                onExportView();
              }}
            >
              Export the whole view (format is chosen in the toolbar)
            </button>
            <button className="secondary-button" type="button" onClick={onSendToChat}>
              Send the viewed table to the chat
            </button>
          </div>
        )}

        {/* ------------------------------------------------------------ Apply (calculations) */}

        {isCalculation && (
          <>
            <small style={muted}>
              Calculated for every row of the sheet and saved as a step you can remove. The stored file is never changed.
            </small>

            {formula ? (
              <div style={formulaStyle}>
                <strong>Formula: </strong>
                {formula}
              </div>
            ) : (
              <small style={muted}>Fill in every field to see the formula.</small>
            )}

            <div style={rowStyle}>
              <button className="primary-button" type="button" disabled={busy || !step} onClick={apply}>
                {busy ? "Applying…" : "Apply"}
              </button>
            </div>
          </>
        )}

        {done && <small style={{ ...muted, color: "#39b9b2" }}>{done}</small>}

        {error && (
          <div className="inline-error" role="alert">
            {error}
          </div>
        )}
      </div>
    </div>
  );
}

function StatsView({ stats }: { stats: SelectionStats }) {
  const figures: [string, number | null | undefined][] = [
    ["Cells", stats.cells],
    ["Blank", stats.blank],
    ["Numbers", stats.numeric],
    ["Text", stats.text],
    ["Sum", stats.sum],
    ["Mean", stats.mean],
    ["Median", stats.median],
    ["Minimum", stats.min],
    ["Maximum", stats.max],
    ["Std. deviation", stats.std],
  ];

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 8 }}>
        {figures
          .filter(([, value]) => value !== undefined && value !== null)
          .map(([label, value]) => (
            <div key={label} style={{ border: "1px solid var(--ops-border)", borderRadius: 8, padding: "8px 10px" }}>
              <small style={muted}>{label}</small>
              <div style={{ fontSize: 16, fontWeight: 600 }}>{typeof value === "number" ? value.toLocaleString() : value}</div>
            </div>
          ))}
      </div>

      {stats.by_column.length > 0 && (
        <div style={{ overflow: "auto", maxHeight: "30dvh", border: "1px solid var(--ops-border)", borderRadius: 8 }}>
          <table style={{ borderCollapse: "collapse", fontSize: 12, minWidth: "100%" }}>
            <thead>
              <tr>
                {["Column", "Blank", "Numbers", "Mean", "Min", "Max"].map((heading) => (
                  <th key={heading} style={{ padding: "6px 10px", textAlign: "left", borderBottom: "1px solid var(--ops-border)" }}>
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {stats.by_column.map((column) => (
                <tr key={column.column}>
                  <td style={{ padding: "6px 10px", borderBottom: "1px solid var(--ops-border)" }}>{column.column}</td>
                  <td style={{ padding: "6px 10px", borderBottom: "1px solid var(--ops-border)" }}>{column.blank.toLocaleString()}</td>
                  <td style={{ padding: "6px 10px", borderBottom: "1px solid var(--ops-border)" }}>{column.numeric.toLocaleString()}</td>
                  <td style={{ padding: "6px 10px", borderBottom: "1px solid var(--ops-border)" }}>{column.mean ?? ""}</td>
                  <td style={{ padding: "6px 10px", borderBottom: "1px solid var(--ops-border)" }}>{column.min ?? ""}</td>
                  <td style={{ padding: "6px 10px", borderBottom: "1px solid var(--ops-border)" }}>{column.max ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}