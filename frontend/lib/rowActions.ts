import { API_URL } from "./config";
import { authFetch, formatApiError } from "./authFetch";

export type RowToDelete = { id: number; values: unknown[] };

/** Saves a step that deletes rows from the sheet's view. The stored file is never changed. */
export async function deleteRows(fileId: string, sheet: string, rows: RowToDelete[]) {
  let response: Response;

  try {
    response = await authFetch(`${API_URL}/data/transforms/add`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file_id: fileId, sheet, step: { op: "drop_rows", rows } }),
    });
  } catch (error) {
    throw new Error(`Could not reach the analysis backend (${error instanceof Error ? error.message : "unknown error"}).`);
  }

  const body = await response.json().catch(() => null);

  if (!response.ok) throw new Error(formatApiError(body?.detail, "The rows could not be deleted."));

  return body;
}
