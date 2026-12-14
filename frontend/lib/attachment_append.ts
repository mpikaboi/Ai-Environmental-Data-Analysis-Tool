// APPEND the code below to the END of frontend/lib/dataExplorer.ts.
// The post() helper and TableQuery type are already defined in that file.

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
