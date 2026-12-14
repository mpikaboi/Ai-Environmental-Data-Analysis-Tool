import { API_URL } from "./config";
import { authFetch, formatApiError } from "./authFetch";

/** The quick arithmetic options. The keys must match OPERATIONS in backend/quick_calc.py. */
export const QUICK_OPERATIONS = [
  { key: "sum", label: "Add (sum)" },
  { key: "product", label: "Multiply (product)" },
  { key: "average", label: "Average" },
  { key: "subtract", label: "Subtract (first − the rest)" },
  { key: "count", label: "Count numbers" },
  { key: "min", label: "Minimum" },
  { key: "max", label: "Maximum" },
  { key: "median", label: "Median" },
  { key: "range", label: "Range (max − min)" },
  { key: "stdev", label: "Standard deviation" },
] as const;

export type QuickResult = { operation: string; result: number; count: number; ignored: number };

/** Sends the selected cell values to Python, which returns the result. */
export async function quickCalculation(values: unknown[], operation: string): Promise<QuickResult> {
  let response: Response;

  try {
    response = await authFetch(`${API_URL}/data/quick-calc`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ values, operation }),
    });
  } catch (error) {
    throw new Error(`Could not reach the analysis backend (${error instanceof Error ? error.message : "unknown error"}).`);
  }

  const body = await response.json().catch(() => null);

  if (!response.ok) throw new Error(formatApiError(body?.detail, "Could not calculate."));

  return body as QuickResult;
}