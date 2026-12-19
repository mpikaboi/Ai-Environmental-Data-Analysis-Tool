"use client";

import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { calculateFormula } from "../../lib/formula";
import { inputStyle, messageOf, muted } from "./viewKit";
import { RapidAnswerDisplay, type RadLine } from "./RapidAnswerDisplay";

export type ToolId = "none" | "clean" | "elevation" | "coordinates";

type FunctionInfo = { name: string; template: string; help: string };
type Category = { id: string; label: string; functions: FunctionInfo[] };

/** The functions Python evaluates. The list matches backend/formula_engine.py. */
const LIBRARY: Category[] = [
  {
    id: "math",
    label: "Maths & Trig",
    functions: [
      { name: "ROUND", template: "ROUND(, 2)", help: "Round to decimal places" },
      { name: "ABS", template: "ABS()", help: "Absolute value" },
      { name: "SQRT", template: "SQRT()", help: "Square root" },
      { name: "LN", template: "LN()", help: "Natural logarithm" },
      { name: "LOG10", template: "LOG10()", help: "Base-10 logarithm" },
      { name: "EXP", template: "EXP()", help: "e raised to a power" },
      { name: "POWER", template: "POWER(, 2)", help: "A raised to the power B" },
      { name: "MOD", template: "MOD(, )", help: "Remainder after division" },
    ],
  },
  {
    id: "stats",
    label: "Statistical",
    functions: [
      { name: "SUM", template: "SUM()", help: "Total (a column, block or cells)" },
      { name: "AVERAGE", template: "AVERAGE()", help: "Mean (a column, block or cells)" },
      { name: "MEDIAN", template: "MEDIAN()", help: "Median" },
      { name: "MIN", template: "MIN()", help: "Smallest value" },
      { name: "MAX", template: "MAX()", help: "Largest value" },
      { name: "COUNT", template: "COUNT()", help: "How many numbers" },
      { name: "STDEV", template: "STDEV()", help: "Standard deviation" },
    ],
  },
  {
    id: "logical",
    label: "Logical",
    functions: [
      { name: "IF", template: "IF(, , )", help: "If a test is true, one value; otherwise another" },
      { name: "AND", template: "AND(, )", help: "True when every test is true" },
      { name: "OR", template: "OR(, )", help: "True when any test is true" },
      { name: "NOT", template: "NOT()", help: "Reverses a true or false" },
      { name: "ISBLANK", template: "ISBLANK()", help: "True for an empty cell" },
    ],
  },
  {
    id: "text",
    label: "Text",
    functions: [
      { name: "LEN", template: "LEN()", help: "Number of characters" },
      { name: "UPPER", template: "UPPER()", help: "Capitals" },
      { name: "LOWER", template: "LOWER()", help: "Lower case" },
      { name: "TRIM", template: "TRIM()", help: "Remove extra spaces" },
      { name: "LEFT", template: "LEFT(, 3)", help: "First characters" },
      { name: "RIGHT", template: "RIGHT(, 3)", help: "Last characters" },
    ],
  },
  {
    id: "date",
    label: "Date & Time",
    functions: [
      { name: "YEAR", template: "YEAR()", help: "Year of a date" },
      { name: "MONTH", template: "MONTH()", help: "Month of a date" },
      { name: "DAY", template: "DAY()", help: "Day of a date" },
      { name: "DAYS", template: "DAYS(, )", help: "Days from the second date to the first" },
    ],
  },
  {
    id: "financial",
    label: "Financial",
    functions: [{ name: "PMT", template: "PMT(, , )", help: "Payment per period (rate, periods, amount)" }],
  },
];

export function FormulasRibbon({
  tool,
  onTool,
  transformsCount,
  showSummary,
  onToggleSummary,
  columns,
  fileId,
  sheet,
  onApplied,
}: {
  tool: ToolId;
  onTool: (tool: ToolId) => void;
  transformsCount: number;
  showSummary: boolean;
  onToggleSummary: () => void;
  columns: string[];
  fileId: string;
  sheet: string;
  onApplied: () => void;
}) {
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [expression, setExpression] = useState("");
  const [newName, setNewName] = useState("");
  const [recent, setRecent] = useState<FunctionInfo[]>([]);
  const [busy, setBusy] = useState(false);
  const [formulaLines, setFormulaLines] = useState<RadLine[]>([]);
  const lineIdRef = useRef(0);

  const menuItems: FunctionInfo[] =
    openMenu === "recent" ? recent : LIBRARY.find((category) => category.id === openMenu)?.functions ?? [];

  function pushLine(line: Omit<RadLine, "id">) {
    lineIdRef.current += 1;
    const id = lineIdRef.current;
    setFormulaLines((previous) => [...previous.slice(-19), { ...line, id }]);
  }

  function startFormula() {
    setExpression((current) => (current.trim() === "" ? "=" : current));
  }

  function insert(fn: FunctionInfo) {
    setExpression((current) => (current.trim() === "" ? "=" : current) + fn.template);
    setRecent((list) => [fn, ...list.filter((item) => item.name !== fn.name)].slice(0, 6));
    setOpenMenu(null);
  }

  function insertText(text: string) {
    setExpression((current) => (current.trim() === "" ? "=" : current) + text);
  }

  /** Apply: calculates the formula with Python and writes the answer to the Formula Answer Display. */
  async function apply() {
    const formula = expression.trim().replace(/^=/, "").trim();
    const name = newName.trim();

    if (!formula) {
      pushLine({
        expression: "(empty formula)",
        result: "Type a formula first, for example [Depth] * 0.3048 or A16 + B16.",
        error: true,
      });
      return;
    }

    setBusy(true);

    try {
      const result = await calculateFormula(fileId, sheet, formula, name);

      if (result.saved) {
        pushLine({
          expression: `= ${formula}`,
          result: `Column added: ${name || "Formula result"}`,
          note: "The original file is unchanged.",
        });
        onApplied();
      } else {
        pushLine({
          expression: `= ${formula}`,
          result: formatAnswer(result.answer),
          note: "Nothing was added to the table.",
        });
      }
    } catch (failure) {
      pushLine({
        expression: `= ${formula}`,
        result: messageOf(failure, "The formula could not be calculated."),
        error: true,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Formulas" className="formulas-ribbon" style={ribbonStyle}>
      <style>{themeCss}</style>

      <div style={titleStyle}>Formulas</div>

      <div style={groupsRow}>
        <Group title="Views">
          <RibbonButton active={tool === "none"} onClick={() => onTool("none")}>
            Browse
          </RibbonButton>
          <RibbonButton active={showSummary} onClick={onToggleSummary}>
            {showSummary ? "Hide column summary" : "Column summary"}
          </RibbonButton>
        </Group>

        <Group title="Tools">
          <RibbonButton active={tool === "clean"} onClick={() => onTool("clean")}>
            Clean &amp; shape{transformsCount ? ` (${transformsCount})` : ""}
          </RibbonButton>
          <RibbonButton active={tool === "elevation"} onClick={() => onTool("elevation")}>
            Calculate elevation
          </RibbonButton>
          <RibbonButton active={tool === "coordinates"} onClick={() => onTool("coordinates")}>
            Compare locations
          </RibbonButton>
        </Group>

        <Group title="Function Library">
          <RibbonButton onClick={startFormula}>fx Insert Function</RibbonButton>
          <RibbonButton onClick={() => insert({ name: "SUM", template: "SUM()", help: "Total" })}>AutoSum</RibbonButton>
          <RibbonButton
            active={openMenu === "recent"}
            disabled={recent.length === 0}
            onClick={() => setOpenMenu(openMenu === "recent" ? null : "recent")}
          >
            Recently Used ▾
          </RibbonButton>
          {LIBRARY.map((category) => (
            <RibbonButton
              key={category.id}
              active={openMenu === category.id}
              onClick={() => setOpenMenu(openMenu === category.id ? null : category.id)}
            >
              {category.label} ▾
            </RibbonButton>
          ))}
        </Group>
      </div>

      {openMenu && (
        <div role="menu" style={menuStyle}>
          {menuItems.map((fn) => (
            <button key={fn.name} type="button" role="menuitem" onClick={() => insert(fn)} style={menuItem}>
              <strong style={{ fontFamily: "ui-monospace, Consolas, monospace" }}>{fn.name}</strong>{" "}
              <span style={muted}>{fn.help}</span>
            </button>
          ))}
        </div>
      )}

      <div style={barStyle}>
        <input
          aria-label="New column name"
          placeholder="New column name"
          value={newName}
          onChange={(event) => setNewName(event.target.value)}
          style={{ ...inputStyle, width: 180 }}
        />
        <input
          aria-label="Formula"
          placeholder="=[Collar elevation] - [Water level]   or   =A16 + B16"
          value={expression}
          onChange={(event) => setExpression(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && apply()}
          style={{ ...inputStyle, flex: 1, minWidth: 260, fontFamily: "ui-monospace, Consolas, monospace" }}
        />
        <button className="primary-button" type="button" onClick={apply} disabled={busy}>
          {busy ? "Applying…" : "Apply"}
        </button>
      </div>

      {/* Formula Answer Display, directly after the Apply button */}
      <RapidAnswerDisplay
        title="Formula Answer Display"
        lines={formulaLines}
        busy={busy}
        onClear={() => setFormulaLines([])}
      />

      {columns.length > 0 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <small style={muted}>Columns:</small>
          {columns.slice(0, 40).map((name) => (
            <button key={name} type="button" onClick={() => insertText(`[${name}]`)} style={chip}>
              [{name}]
            </button>
          ))}
          {columns.length > 40 && <small style={muted}>and {columns.length - 40} more: type them in [square brackets]</small>}
        </div>
      )}

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        <small style={muted}>Cells and blocks:</small>
        {["A16", "A2:A10", "16:16", "A:A"].map((reference) => (
          <button key={reference} type="button" onClick={() => insertText(reference)} style={chip}>
            {reference}
          </button>
        ))}
      </div>

      <small style={muted}>
        A formula that uses only cells or blocks (such as A16 + B16 or SUM(A2:A10)) gives one answer. A formula that uses
        a column (such as [Pb ppm] / 1000) adds a new column with a result for every row. Row numbers follow the sheet's
        stored order, not the current sort. The original file is never changed.
      </small>
    </section>
  );
}

function formatAnswer(value: number | string | null): string {
  if (value === null) return "blank";
  if (typeof value === "number") return value.toLocaleString(undefined, { maximumFractionDigits: 6 });
  return String(value);
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div style={groupStyle}>
      <div style={groupBody}>{children}</div>
      <small style={{ ...muted, textAlign: "center" }}>{title}</small>
    </div>
  );
}

function RibbonButton({
  active,
  disabled,
  onClick,
  children,
}: {
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={active ? "primary-button" : "secondary-button"}
      style={buttonStyle}
    >
      {children}
    </button>
  );
}

const themeCss = `
  .formulas-ribbon { --fr-menu: #0f1d24; --fr-border: rgba(255, 255, 255, 0.14); }
  @media (prefers-color-scheme: light) {
    .formulas-ribbon { --fr-menu: #ffffff; --fr-border: rgba(0, 0, 0, 0.14); }
  }
  :root[data-theme="light"] .formulas-ribbon { --fr-menu: #ffffff; --fr-border: rgba(0, 0, 0, 0.14); }
  :root[data-theme="dark"] .formulas-ribbon { --fr-menu: #0f1d24; --fr-border: rgba(255, 255, 255, 0.14); }
`;

const ribbonStyle: CSSProperties = {
  display: "grid",
  gap: 10,
  padding: 12,
  borderRadius: 10,
  border: "1px solid var(--border)",
  minWidth: 0,
};

const titleStyle: CSSProperties = {
  fontSize: 12,
  fontWeight: 700,
  letterSpacing: "0.06em",
  textTransform: "uppercase",
  color: "#39b9b2",
};

const groupsRow: CSSProperties = { display: "flex", flexWrap: "wrap", gap: 0 };

const groupStyle: CSSProperties = {
  display: "grid",
  gap: 4,
  padding: "0 12px",
  borderRight: "1px solid var(--border)",
  alignContent: "start",
};

const groupBody: CSSProperties = { display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" };

const buttonStyle: CSSProperties = { padding: "5px 10px", fontSize: 12 };

const barStyle: CSSProperties = { display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" };

const menuStyle: CSSProperties = {
  display: "grid",
  gap: 2,
  maxHeight: 240,
  overflow: "auto",
  padding: 4,
  borderRadius: 8,
  border: "1px solid var(--fr-border)",
  background: "var(--fr-menu)",
};

const menuItem: CSSProperties = {
  display: "block",
  width: "100%",
  textAlign: "left",
  padding: "6px 8px",
  background: "none",
  border: "none",
  borderRadius: 6,
  color: "inherit",
  cursor: "pointer",
  font: "inherit",
  fontSize: 12,
};

const chip: CSSProperties = {
  padding: "2px 8px",
  borderRadius: 12,
  border: "1px solid var(--border)",
  background: "none",
  color: "inherit",
  fontSize: 11,
  fontFamily: "ui-monospace, Consolas, monospace",
  cursor: "pointer",
};