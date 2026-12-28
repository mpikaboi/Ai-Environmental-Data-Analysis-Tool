import { API_URL } from "./config";
import { authFetch, formatApiError } from "./authFetch";

export type SheetInfo = { name: string; rows: number; columns: number };
export type SheetList = { file_id: string; name: string; sheets: SheetInfo[] };

export type Heading = { letter: string; name: string; type: string; filled: number };

export type TablePage = {
  sheet: string;
  columns: string[];
  headings?: Heading[];
  rows: unknown[][];
  first_row_number: number;
  page: number;
  pages: number;
  page_size: number;
  total_rows: number;
  all_rows: number;
};

export type Filter = { column: string; op: string; value: string };

export const OPERATORS: { value: string; label: string; needsValue: boolean }[] = [
  { value: "=", label: "equals", needsValue: true },
  { value: "!=", label: "does not equal", needsValue: true },
  { value: ">", label: "is greater than", needsValue: true },
  { value: ">=", label: "is at least", needsValue: true },
  { value: "<", label: "is less than", needsValue: true },
  { value: "<=", label: "is at most", needsValue: true },
  { value: "contains", label: "contains", needsValue: true },
  { value: "not_contains", label: "does not contain", needsValue: true },
  { value: "is_empty", label: "is empty", needsValue: false },
  { value: "not_empty", label: "is not empty", needsValue: false },
];

export type TableQuery = {
  sheet: string;
  page: number;
  pageSize: number;
  search: string;
  sort: string;
  desc: boolean;
  filters: Filter[];
};

export type ColumnSummary = {
  name: string;
  type: string;
  missing: number;
  missing_percent: number;
  unique: number;
  min?: number;
  median?: number;
  max?: number;
  mean?: number;
  std?: number | null;
};

export type SheetProfile = { sheet: string; rows: number; columns: number; duplicate_rows: number | null; column_profiles: ColumnSummary[] };
export type FileProfile = { name: string; saved: boolean; sheets: SheetProfile[] };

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
  if (query.filters?.length) search.set("filters", JSON.stringify(query.filters));

  return search.toString();
};

export type SheetInfoState = SheetInfo & { cleaned: boolean; view: Partial<TableQuery> };
export type SheetListState = { file_id: string; name: string; sheets: SheetInfoState[] };

export const getSheets = (fileId: string) => call<SheetListState>(`/data/sheets/${fileId}`, "Could not load the sheets.");

/** The statistics of every sheet. Saved after the first time, so later opens are instant. */
export const getProfile = (fileId: string, refresh = false) =>
  call<FileProfile>(`/data/profile/${fileId}${refresh ? "?refresh=true" : ""}`, "Could not load the column summary.");

export type TablePageResult = TablePage & { skipped_steps: { step: TransformStep; reason: string }[] };

export const getTable = (fileId: string, query: TableQuery) =>
  call<TablePageResult>(`/data/table/${fileId}?${params(query)}`, "Could not load the table.");

export type ExportFormat = "csv" | "xlsx" | "json";

const EXTENSIONS: Record<ExportFormat, string> = { csv: "csv", xlsx: "xlsx", json: "json" };

/** Downloads the sheet (with the current search, sort and filters) in the chosen format. */
export async function downloadTable(fileId: string, query: TableQuery, fileName: string, format: ExportFormat = "csv") {
  const response = await authFetch(
    `${API_URL}/data/export/${fileId}?${params({ ...query, page: 0, pageSize: 0 })}&format=${format}`
  );

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(formatApiError(body?.detail, "Could not export the table."));
  }

  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");

  link.href = url;
  link.download = `${fileName}.${EXTENSIONS[format]}`;
  link.click();
  URL.revokeObjectURL(url);
}

/** Kept for compatibility; prefer downloadTable with a format. */
export const downloadCsv = (fileId: string, query: TableQuery, fileName: string) => downloadTable(fileId, query, fileName, "csv");

export const isTableFile = (name: string) => /\.(csv|xlsx|xls)$/i.test(name);

// ------------------------------------------------------------- clean & shape

export type TransformStep =
  | { op: "drop_column"; column?: string; columns?: string[] }
  | { op: "drop_empty_columns" }
  | { op: "drop_rows_with_only"; columns: string[]; mode?: "only_these" | "incomplete" }
  | { op: "rename_column"; column: string; to: string }
  | { op: "drop_duplicates"; columns?: string[] }
  | { op: "drop_empty_rows"; columns?: string[] }
  | { op: "fill_missing"; column: string; method: "mean" | "median" | "mode" | "zero" | "value"; value?: string }
  | { op: "cast_type"; column: string; type: "number" | "text" | "date" }
  | { op: "calculate_elevation"; collar_column: string; water_column: string; new_column?: string };

export type TransformPreview = {
  sheet: string;
  skipped_steps: { step: TransformStep; reason: string }[];
  preview: TablePage;
};

const post = async <T>(path: string, body: unknown, fallback: string): Promise<T> => {
  let response: Response;

  try {
    response = await authFetch(`${API_URL}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (error) {
    throw new Error(`Could not reach the analysis backend (${error instanceof Error ? error.message : "unknown error"}).`);
  }

  const result = await response.json().catch(() => null);

  if (!response.ok) throw new Error(formatApiError(result?.detail, fallback));

  return result as T;
};

export const getTransforms = (fileId: string, sheet: string) =>
  call<{ sheet: string; transforms: TransformStep[] }>(
    `/data/transforms/${fileId}?sheet=${encodeURIComponent(sheet)}`,
    "Could not load the cleaning steps."
  );

export const addTransform = (fileId: string, sheet: string, step: TransformStep) =>
  post<TransformPreview>("/data/transforms/add", { file_id: fileId, sheet, step }, "Could not apply that step.");

export const setTransforms = (fileId: string, sheet: string, transforms: TransformStep[]) =>
  post<TransformPreview>("/data/transforms/set", { file_id: fileId, sheet, transforms }, "Could not update the steps.");

export const clearTransforms = (fileId: string, sheet: string) =>
  post<TransformPreview>("/data/transforms/clear", { file_id: fileId, sheet, step: {} }, "Could not clear the steps.");

// --------------------------------------------------------------- elevation

export const addElevation = (fileId: string, sheet: string, collarColumn: string, waterColumn: string, newColumn = "Elevation") =>
  post<TransformPreview>(
    "/data/elevation",
    { file_id: fileId, sheet, collar_column: collarColumn, water_column: waterColumn, new_column: newColumn },
    "Could not calculate the elevation."
  );

// -------------------------------------------------------------- coordinates

export type CoordinateCandidates = {
  sheet: string;
  id_candidates: string[];
  lat_candidates: string[];
  lon_candidates: string[];
  easting_candidates: string[];
  northing_candidates: string[];
};



/** One borehole's table: its own position, and every other borehole with its distance, nearest first. */
export type DistanceTable = {
  hole: string;
  x: number;
  y: number;
  neighbours: { hole: string; distance_m: number }[];
};

export type DistanceTables = {
  sheet: string;
  unit: string;
  count: number;
  tables: DistanceTable[];
};

export const getCoordinateCandidates = (fileId: string, sheet: string) =>
  call<CoordinateCandidates>(`/data/coordinates/${fileId}?sheet=${encodeURIComponent(sheet)}`, "Could not inspect the columns.");

export const getDistances = (
  fileId: string,
  sheet: string,
  idColumn: string,
  xColumn: string,
  yColumn: string,
  kind: "latlon" | "projected"
) =>
  post<DistanceTables>(
    "/data/distances",
    { file_id: fileId, sheet, id_column: idColumn, x_column: xColumn, y_column: yColumn, kind },
    "Could not compare the borehole locations."
  );

// ------------------------------------------------------------ chat attachments

export type DistanceSettings = { id_column: string; x_column: string; y_column: string; kind: "latlon" | "projected" };

export type ChatAttachmentResult = {
  sheet: string;
  parts: { title: string; text: string; rows_total: number; rows_included: number; truncated: boolean }[];
};

/** The viewed rows (and the distance tables, if settings are given), prepared for the chat. */
export const buildChatAttachment = (fileId: string, query: TableQuery, distances: DistanceSettings | null) =>
  post<ChatAttachmentResult>(
    "/data/attachment",
    {
      file_id: fileId,
      sheet: query.sheet,
      q: query.search,
      sort: query.sort,
      desc: query.desc,
      filters: query.filters,
      distances,
    },
    "Could not prepare the data for the chat."
  );

  // ---------------------------------------------------------- borehole row

export type BoreholeRow = {
  sheet: string;
  number: number;
  total_rows: number;
  values: Record<string, string | number | null>;
  elevation: null | {
    collar: string;
    water: string;
    collar_value: number;
    water_value: number;
    groundwater_elevation: number;
  };
};

/** One borehole's row (by its row #), and the groundwater elevation for it when collar and water are given. */
export const getBorehole = (fileId: string, sheet: string, number: number, collar = "", water = "") => {
  const search = new URLSearchParams({ sheet, number: String(number) });
  if (collar) search.set("collar", collar);
  if (water) search.set("water", water);

  return call<BoreholeRow>(`/data/borehole/${fileId}?${search.toString()}`, "Could not load that borehole.");
};
