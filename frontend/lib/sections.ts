import { API_URL } from "./config";
import { authFetch, formatApiError } from "./authFetch";
import { getSupabase } from "./supabase";

/**
 * File sections: a stored file is read once (by the backend) and saved as sections.
 * A chat then refers to chosen sections by id, so the big file is never re-uploaded
 * and sections can be swapped in and out of the chat at any time.
 */

export type SectionMeta = {
  id: string;
  position: number;
  title: string;
  kind: string;
  preview: string;
  char_count: number;
};

export type SectionListing = {
  file_id: string;
  /** False for a small file: it is not split and is analysed as a whole. */
  large: boolean;
  total_chars: number;
  /** The whole text of a small file, for viewing. */
  whole_text: string | null;
  sections: SectionMeta[];
  /** Most characters the backend will send to the AI in one question. */
  char_limit: number;
  note: string | null;
};

export type PickedSection = { id: string; chars: number; title: string };

/** The sections a chat uses, grouped by the file they belong to. */
export type SectionPick = Record<string, PickedSection[]>;

async function call<T>(path: string, method: "GET" | "POST", fallback: string): Promise<T> {
  let response: Response;

  try {
    response = await authFetch(`${API_URL}${path}`, { method });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unknown error";
    throw new Error(
      `Could not reach the analysis backend at ${API_URL} (${reason}). ` +
        `Open the app at ${typeof window !== "undefined" ? window.location.origin : "this address"} ` +
        "and check that the backend allows it."
    );
  }

  const body = await response.json().catch(() => null);

  if (!response.ok) throw new Error(formatApiError(body?.detail, fallback));

  return body as T;
}

export const getSections = (fileId: string) =>
  call<SectionListing>(`/files/${fileId}/sections`, "GET", "Could not load the sections.");

/** Reads the whole file and saves its sections. With rebuild, replaces sections that already exist. */
export const readFileIntoSections = (fileId: string, rebuild = false) =>
  call<SectionListing>(
    `/files/${fileId}/sections${rebuild ? "?rebuild=true" : ""}`,
    "POST",
    "Could not read the file into sections."
  );

export const getSectionText = (sectionId: string) =>
  call<{ id: string; title: string; text: string }>(`/sections/${sectionId}`, "GET", "Could not load the section.");

// ------------------------------------------------------- what a chat uses

/** File types that can be read into sections. */
export const isSectionFile = (name: string) => /\.(docx|pdf|xlsx|xls|csv|txt|json|xml|kml|kmz)$/i.test(name);

export const sectionIds = (pick: SectionPick) => Object.values(pick).flatMap((list) => list.map((item) => item.id));

export const sectionChars = (pick: SectionPick) =>
  Object.values(pick).reduce((total, list) => total + list.reduce((sum, item) => sum + item.chars, 0), 0);

/** Only sections of files that are attached to the chat count. */
export function activeSections(pick: SectionPick, attachedFileIds: string[]): SectionPick {
  const attached = new Set(attachedFileIds);
  return Object.fromEntries(Object.entries(pick).filter(([fileId, list]) => attached.has(fileId) && list.length));
}

export async function loadChatSections(analysisId: string): Promise<SectionPick> {
  const { data, error } = await getSupabase()
    .from("chat_sections")
    .select("section_id,file_sections(file_id,char_count,title)")
    .eq("analysis_id", analysisId);

  if (error) throw new Error(error.message);

  const pick: SectionPick = {};

  for (const row of (data ?? []) as unknown as {
    section_id: string;
    file_sections: { file_id: string; char_count: number; title: string } | null;
  }[]) {
    if (!row.file_sections) continue;
    (pick[row.file_sections.file_id] ??= []).push({
      id: row.section_id,
      chars: row.file_sections.char_count,
      title: row.file_sections.title || "Section",
    });
  }

  return pick;
}

/** Makes the chat's saved sections exactly the ones given. */
export async function saveChatSections(analysisId: string, pick: SectionPick) {
  const supabase = getSupabase();

  const removed = await supabase.from("chat_sections").delete().eq("analysis_id", analysisId);
  if (removed.error) throw new Error(removed.error.message);

  const ids = sectionIds(pick);
  if (!ids.length) return;

  const added = await supabase
    .from("chat_sections")
    .insert(ids.map((section_id) => ({ analysis_id: analysisId, section_id })));

  if (added.error) throw new Error(added.error.message);
}
