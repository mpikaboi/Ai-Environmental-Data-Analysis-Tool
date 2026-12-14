import { API_URL } from "./config";
import { authFetch, formatApiError } from "./authFetch";

/** Saves one column step (rename or delete) for the sheet. The stored file is never changed. */
async function postColumnStep(fileId: string, sheet: string, step: Record<string, unknown>) {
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

  if (!response.ok) throw new Error(formatApiError(body?.detail, "Could not change the column."));

  return body;
}

export const renameColumn = (fileId: string, sheet: string, column: string, to: string) =>
  postColumnStep(fileId, sheet, { op: "rename_column", column, to });

export const removeColumn = (fileId: string, sheet: string, column: string) =>
  postColumnStep(fileId, sheet, { op: "drop_column", column });