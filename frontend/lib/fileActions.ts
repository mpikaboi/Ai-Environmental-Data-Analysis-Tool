import { getSupabase } from "./supabase";
import type { StoredFile } from "./db";

/** Moves a stored file into a project, or out of any project when projectId is null. */
export async function assignFileToProject(file: StoredFile, projectId: string | null) {
  const { error } = await getSupabase()
    .from("files")
    .update({ project_id: projectId })
    .eq("id", file.id);

  if (error) throw new Error(error.message);
}
