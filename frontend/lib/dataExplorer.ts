import { API_URL } from "./config";
import { authFetch, formatApiError } from "./authFetch";

export type SheetInfo = { name: string; rows: number; columns: number };
export type SheetList = { file_id: string; name: string; sheets: SheetInfo[] };

export type TablePage = {
  sheet: string;
  columns: string[];
  rows: unknown[][];
  first_row_number: number;
  page: number;
  pages: number;
  page_size: number;
  total_rows: number;
  all_rows: number;
};

export type TableQuery = { sheet: string; page: number; pageSize: number; search: string; sort: string; desc: boolean };

async function call<T>(path: string, fallback: string): Promise<T> {
  let response: Response;

  try {
    response = await authFetch(`${API_URL}${path}`);
  } catch (error) {
    throw new Error(
      `Could not reach the analysis backend at ${API_URL} (${error instanceof Error ? error.message : "unknown error"}).`
    );
  }

  const body = await response.json().catch(() => null);

  if (!response.ok) throw new Error(formatApiError(body?.detail, fallback));

  return body as T;
}

const params = (query: Partial<TableQuery>) => {
  const search = new URLSearchParams();

  if (query.sheet) search.set("sheet", query.sheet);
  if (query.page) search.set("page", String(query.page));
  if (query.pageSize) search.set("page_size", String(query.pageSize));
  if (query.search) search.set("q", query.search);
  if (query.sort) search.set("sort", query.sort);
  if (query.desc) search.set("desc", "true");

  return search.toString();
};

export const getSheets = (fileId: string) => call<SheetList>(`/data/sheets/${fileId}`, "Could not load the sheets.");

export const getTable = (fileId: string, query: TableQuery) =>
  call<TablePage>(`/data/table/${fileId}?${params(query)}`, "Could not load the table.");

/** Downloads the sheet (with the current search and sort) as a CSV file. */
export async function downloadCsv(fileId: string, query: TableQuery, fileName: string) {
  const response = await authFetch(`${API_URL}/data/export/${fileId}?${params({ ...query, page: 0, pageSize: 0 })}`);

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(formatApiError(body?.detail, "Could not export the table."));
  }

  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");

  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

export const isTableFile = (name: string) => /\.(csv|xlsx|xls)$/i.test(name);
