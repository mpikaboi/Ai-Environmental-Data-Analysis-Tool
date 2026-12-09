import { API_URL } from "./config";
import { authFetch, formatApiError } from "./authFetch";

export type FlagRule = "range" | "outlier" | "guideline" | "duplicate" | "zambia_bounds" | "date_order";

export type OperationStep =
  | { op: "formula"; expression: string; new_column?: string }
  | { op: "calculate"; column: string; operator: "+" | "-" | "*" | "/"; other_column?: string; constant?: number; new_column?: string }
  | { op: "convert_units"; column: string; factor: number; offset?: number; new_column?: string }
  | { op: "running"; column: string; method: "cumulative" | "rolling_mean"; window?: number; new_column?: string }
  | {
      op: "flag";
      rule: FlagRule;
      column?: string;
      longitude_column?: string;
      latitude_column?: string;
      min?: number;
      max?: number;
      k?: number;
      limit?: number;
      direction?: "above" | "below";
      max_gap_days?: number;
      new_column?: string;
    }
  | { op: "charge_balance"; cations: string[]; anions: string[]; new_column?: string }
  | { op: "hardness"; calcium: string; magnesium: string; new_column?: string }
  | { op: "to_utm"; latitude: string; longitude: string; hemisphere: "north" | "south"; zone: number; easting_column?: string; northing_column?: string };

export type ColumnStats = {
  column: string;
  cells: number;
  blank: number;
  numeric: number;
  sum?: number;
  mean?: number;
  min?: number;
  max?: number;
};

export type SelectionStats = {
  cells: number;
  blank: number;
  numeric: number;
  text: number;
  sum?: number;
  mean?: number;
  median?: number;
  min?: number;
  max?: number;
  std?: number | null;
  by_column: ColumnStats[];
};

const SYMBOL = { "+": "+", "-": "−", "*": "×", "/": "÷" } as const;

/** The formula a step applies, in words. Shown before a step is applied and in the saved steps list. */
export function describeOperation(step: OperationStep): string {
  switch (step.op) {
    case "formula":
      return `${step.new_column ?? "Formula result"} = ${step.expression.replace(/^=/, "").trim()}`;
    case "calculate": {
      const other = step.other_column ?? String(step.constant);
      const name = step.new_column ?? `${step.column} ${step.operator} ${other}`;
      return `${name} = ${step.column} ${SYMBOL[step.operator]} ${other}`;
    }
    case "convert_units": {
      const name = step.new_column ?? `${step.column} (converted)`;
      const offset = step.offset ? ` ${step.offset >= 0 ? "+" : "−"} ${Math.abs(step.offset)}` : "";
      return `${name} = ${step.column} × ${step.factor}${offset}`;
    }
    case "running": {
      const name = step.new_column ?? `${step.column} running total`;
      return step.method === "cumulative"
        ? `${name} = running total of ${step.column}, row by row`
        : `${name} = average of the last ${step.window} rows of ${step.column}`;
    }
    case "flag": {
      const name = step.new_column ?? "Flag";
      switch (step.rule) {
        case "range":
          return `${name} = "Check" where ${step.column} is below ${step.min ?? "(no minimum)"} or above ${step.max ?? "(no maximum)"}`;
        case "outlier":
          return `${name} = "Check" where ${step.column} is outside Q1 − ${step.k ?? 1.5} × IQR to Q3 + ${step.k ?? 1.5} × IQR`;
        case "guideline":
          return `${name} = "Check" where ${step.column} is ${step.direction === "below" ? "below" : "above"} ${step.limit}`;
        case "duplicate":
          return `${name} = "Check" where ${step.column} appears more than once`;
        case "zambia_bounds":
          return `${name} = "Check" where longitude is outside 21.9 to 33.8 or latitude is outside −18.1 to −8.1`;
        case "date_order":
          return `${name} = "Check" where ${step.column} is earlier than the row above, or more than ${step.max_gap_days ?? 31} days after it`;
      }
      return name;
    }
    case "charge_balance":
      return `${step.new_column ?? "Charge balance error (%)"} = 100 × (Σ ${step.cations.join(" + ")} − Σ ${step.anions.join(" + ")}) ÷ (Σ cations + Σ anions)`;
    case "hardness":
      return `${step.new_column ?? "Hardness (mg/L as CaCO3)"} = 2.497 × ${step.calcium} + 4.118 × ${step.magnesium}`;
    case "to_utm":
      return `Easting and Northing (UTM zone ${step.zone} ${step.hemisphere === "south" ? "South" : "North"}, WGS84) from ${step.latitude} and ${step.longitude}`;
    default:
      return "";
  }
}

/** Applies one operation. Python checks it, calculates the column and saves the step. */
export async function applyOperation(fileId: string, sheet: string, step: OperationStep) {
  let response: Response;

  try {
    response = await authFetch(`${API_URL}/data/transforms/add`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file_id: fileId, sheet, step }),
    });
  } catch (error) {
    throw new Error(`Could not reach the analysis backend (${error instanceof Error ? error.message : "unknown error"}).`);
  }

  const body = await response.json().catch(() => null);

  if (!response.ok) throw new Error(formatApiError(body?.detail, "Could not apply that operation."));

  return body;
}

/** Statistics for the selected cells, calculated by Python. Nothing is stored. */
export async function getSelectionStats(rows: unknown[][]): Promise<SelectionStats> {
  let response: Response;

  try {
    response = await authFetch(`${API_URL}/data/selection-stats`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rows }),
    });
  } catch (error) {
    throw new Error(`Could not reach the analysis backend (${error instanceof Error ? error.message : "unknown error"}).`);
  }

  const body = await response.json().catch(() => null);

  if (!response.ok) throw new Error(formatApiError(body?.detail, "Could not calculate the statistics."));

  return body as SelectionStats;
}