import { API_URL } from "./config";
import { authFetch, formatApiError } from "./authFetch";

export type FormulaAnswer = {
  sheet: string;
  answer: number | string | null;
  saved: boolean;
};

/**
 * Calculates a formula in Python. A formula that uses only cells or blocks returns one answer.
 * A formula that uses a whole column adds a new column (saved = true).
 */
export async function calculateFormula(
  fileId: string,
  sheet: string,
  expression: string,
  newColumn: string,
): Promise<FormulaAnswer> {
  let response: Response;

  try {
    response = await authFetch(`${API_URL}/data/formula`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file_id: fileId, sheet, expression, new_column: newColumn }),
    });
  } catch (error) {
    throw new Error(`Could not reach the analysis backend (${error instanceof Error ? error.message : "unknown error"}).`);
  }

  const body = await response.json().catch(() => null);

  if (!response.ok) throw new Error(formatApiError(body?.detail, "The formula could not be calculated."));

  return body as FormulaAnswer;
}