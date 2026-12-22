import { getSupabase } from "./supabase";

const BUCKET = "datasets";

export type Project = {
  id: string;
  name: string;
  description: string | null;
  created_at: string;
  file_count: number;
  analysis_count: number;
};

export type StoredFile = {
  id: string;
  name: string;
  file_type: string;
  size_bytes: number;
  storage_path: string;
  project_id: string | null;
  project_name: string | null;
  folder_id?: string | null;
  created_at: string;
};

export type Overview = {
  projects: number;
  files: number;
  analyses: number;
  openTasks: number;
  storageBytes: number;
};

type ProjectRow = {
  id: string;
  name: string;
  description: string | null;
  created_at: string;
  files: { count: number }[] | null;
  analyses: { count: number }[] | null;
};

type FileRow = {
  id: string;
  name: string;
  file_type: string;
  size_bytes: number;
  storage_path: string;
  project_id: string | null;
  folder_id: string | null;
  created_at: string;
  projects: { name: string } | null;
};

function fail(error: { message: string }): never {
  throw new Error(error.message);
}

/** Identifies a browser File so we don't upload the same one twice. */
export function fileKey(file: File) {
  return `${file.name}|${file.size}|${file.lastModified}`;
}

// ---------------------------------------------------------------- projects

export async function listProjects(): Promise<Project[]> {
  const { data, error } = await getSupabase()
    .from("projects")
    .select("id,name,description,created_at,files(count),analyses(count)")
    .order("created_at", { ascending: false });

  if (error) fail(error);

  return ((data ?? []) as ProjectRow[]).map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    created_at: row.created_at,
    file_count: row.files?.[0]?.count ?? 0,
    analysis_count: row.analyses?.[0]?.count ?? 0,
  }));
}

export type ProjectTask = {
  id: string;
  project_id: string;
  title: string;
  done: boolean;
  created_at: string;
};

/** Turns "one task per line" text into a clean list (bullets and numbers are stripped). */
export function parseTasks(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*\u2022]|\d+[.)])\s*/, "").trim())
    .filter(Boolean)
    .map((line) => line.slice(0, 300))
    .slice(0, 50);
}

export async function createProject(
  name: string,
  description: string | null,
  tasks: string[] = []
): Promise<string> {
  const supabase = getSupabase();

  const { data, error } = await supabase
    .from("projects")
    .insert({ name, description })
    .select("id")
    .single();

  if (error || !data) fail(error ?? { message: "Could not create the project." });

  const projectId = data.id as string;

  if (tasks.length) {
    const added = await supabase
      .from("tasks")
      .insert(tasks.map((title) => ({ project_id: projectId, title })));

    if (added.error) {
      fail({
        message: `The project was created, but its tasks could not be saved: ${added.error.message}`,
      });
    }
  }

  return projectId;
}

export async function listAllTasks(): Promise<ProjectTask[]> {
  const { data, error } = await getSupabase()
    .from("tasks")
    .select("id,project_id,title,done,created_at")
    .order("created_at", { ascending: true });

  if (error) fail(error);

  return (data ?? []) as ProjectTask[];
}

export async function addTask(projectId: string, title: string) {
  const { error } = await getSupabase()
    .from("tasks")
    .insert({ project_id: projectId, title: title.slice(0, 300) });

  if (error) fail(error);
}

export async function setTaskDone(taskId: string, done: boolean) {
  const { error } = await getSupabase().from("tasks").update({ done }).eq("id", taskId);
  if (error) fail(error);
}

export async function deleteTask(taskId: string) {
  const { error } = await getSupabase().from("tasks").delete().eq("id", taskId);
  if (error) fail(error);
}

export async function deleteProject(id: string) {
  const { error } = await getSupabase().from("projects").delete().eq("id", id);
  if (error) fail(error);
}

// ------------------------------------------------------------------- files

export async function listFiles(): Promise<StoredFile[]> {
  const { data, error } = await getSupabase()
    .from("files")
    .select(
      "id,name,file_type,size_bytes,storage_path,project_id,folder_id,created_at,projects(name)"
    )
    .order("created_at", { ascending: false });

  if (error) fail(error);

  return ((data ?? []) as unknown as FileRow[]).map((row) => ({
    id: row.id,
    name: row.name,
    file_type: row.file_type,
    size_bytes: row.size_bytes,
    storage_path: row.storage_path,
    project_id: row.project_id,
    project_name: row.projects?.name ?? null,
    folder_id: row.folder_id,
    created_at: row.created_at,
  }));
}

/**
 * Uploads each file to Storage and records it in the `files` table.
 * `onSaved` fires per file, so a failure half-way doesn't lose track of
 * the files that did save.
 */
export async function storeFiles(
  files: File[],
  projectId: string | null,
  onSaved: (key: string, fileId: string) => void,
  folderId: string | null = null
) {
  const supabase = getSupabase();
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user.id;

  if (!userId) throw new Error("You are not connected to your workspace yet.");

  for (const file of files) {
    const dot = file.name.lastIndexOf(".");
    const extension = dot > -1 ? file.name.slice(dot).toLowerCase() : "";
    const path = `${userId}/${crypto.randomUUID()}${extension}`;

    const upload = await supabase.storage.from(BUCKET).upload(path, file, {
      contentType: file.type || "application/octet-stream",
    });

    if (upload.error) {
      throw new Error(`Could not upload ${file.name}: ${upload.error.message}`);
    }

    const insert = await supabase
      .from("files")
      .insert({
        name: file.name,
        file_type: extension,
        size_bytes: file.size,
        storage_path: path,
        project_id: projectId,
        folder_id: folderId,
      })
      .select("id")
      .single();

    if (insert.error || !insert.data) {
      await supabase.storage.from(BUCKET).remove([path]);
      throw new Error(
        `Could not save ${file.name}: ${insert.error?.message ?? "unknown error"}`
      );
    }

    onSaved(fileKey(file), insert.data.id as string);
  }
}

export async function getFileUrl(file: StoredFile): Promise<string> {
  const { data, error } = await getSupabase()
    .storage.from(BUCKET)
    .createSignedUrl(file.storage_path, 60, { download: file.name });

  if (error || !data) throw new Error(error?.message ?? "Could not create download link.");
  return data.signedUrl;
}

export async function deleteFile(file: StoredFile) {
  const supabase = getSupabase();

  const { error } = await supabase.from("files").delete().eq("id", file.id);

  if (error) {
    if ((error as { code?: string }).code === "23503") {
      throw new Error(
        "This file was used in an analysis, so it is kept to preserve that analysis' source data."
      );
    }
    fail(error);
  }

  await supabase.storage.from(BUCKET).remove([file.storage_path]);
}

// -------------------------------------------------------------- analyses

/** One structured record from an analysis, saved to analysis_results. */
export type AnalysisResultInput = {
  result_type: "statistical" | "finding" | "interpretation";
  result_data: Record<string, unknown>;
  confidence?: number | null;
};

/**
 * Saves the structured results of one run. Never throws: the written answer is
 * already saved, so a failure here is returned as a message for the caller to show.
 */
async function saveRunResults(
  analysisId: string,
  runId: string,
  results: AnalysisResultInput[]
): Promise<string | null> {
  if (!results.length) return null;

  try {
    const { error } = await getSupabase()
      .from("analysis_results")
      .insert(
        results.map((item) => ({
          analysis_id: analysisId,
          analysis_run_id: runId,
          result_type: item.result_type,
          result_data: item.result_data,
          confidence: item.confidence ?? null,
        }))
      );

    return error ? error.message : null;
  } catch (error) {
    return error instanceof Error ? error.message : "unknown error";
  }
}

export async function saveAnalysis(input: {
  title: string;
  projectId: string | null;
  fileIds: string[];
  prompt: string;
  result: string;
  model: string | null;
  results?: AnalysisResultInput[];
}): Promise<{ analysisId: string; resultsWarning: string | null }> {
  const supabase = getSupabase();

  const created = await supabase
    .from("analyses")
    .insert({ title: input.title, project_id: input.projectId })
    .select("id")
    .single();

  if (created.error || !created.data) {
    fail(created.error ?? { message: "Could not create the analysis." });
  }

  const analysisId = created.data.id as string;
  let runId = "";

  try {
    if (input.fileIds.length) {
      const links = await supabase
        .from("analysis_files")
        .insert(input.fileIds.map((file_id) => ({ analysis_id: analysisId, file_id })));

      if (links.error) fail(links.error);
    }

    const run = await supabase
      .from("analysis_runs")
      .insert({
        analysis_id: analysisId,
        prompt: input.prompt,
        result: input.result,
        model: input.model,
      })
      .select("id")
      .single();

    if (run.error || !run.data) {
      fail(run.error ?? { message: "Could not save the analysis result." });
    }

    runId = run.data.id as string;
  } catch (error) {
    // Don't leave a half-saved analysis behind.
    await supabase.from("analyses").delete().eq("id", analysisId);
    throw error;
  }

  const resultsWarning = await saveRunResults(analysisId, runId, input.results ?? []);

  return { analysisId, resultsWarning };
}

// --------------------------------------------------------------- overview

export async function getOverview(): Promise<Overview> {
  const supabase = getSupabase();
  const count = (table: string) =>
    supabase.from(table).select("id", { count: "exact", head: true });

  const [projects, files, analyses, openTasks, sizes] = await Promise.all([
    count("projects"),
    count("files"),
    count("analyses"),
    supabase.from("tasks").select("id", { count: "exact", head: true }).eq("done", false),
    supabase.from("files").select("size_bytes"),
  ]);

  for (const result of [projects, files, analyses, openTasks, sizes]) {
    if (result.error) fail(result.error);
  }

  const storageBytes = ((sizes.data ?? []) as { size_bytes: number }[]).reduce(
    (total, row) => total + Number(row.size_bytes),
    0
  );

  return {
    projects: projects.count ?? 0,
    files: files.count ?? 0,
    analyses: analyses.count ?? 0,
    openTasks: openTasks.count ?? 0,
    storageBytes,
  };
}

// ---------------------------------------------------------- conversations
// A conversation is a row in `analyses`. Each question and answer inside it
// is a row in `analysis_runs` (prompt = question, result = answer).

export type ConversationSummary = {
  id: string;
  title: string;
  updated_at: string;
  project_id: string | null;
};

export type ChatTurn = {
  id: string;
  prompt: string;
  result: string;
  model: string | null;
  created_at: string;
};

type LinkedFileRow = {
  files: Omit<FileRow, "projects"> | null;
};

export async function listConversations(): Promise<ConversationSummary[]> {
  const { data, error } = await getSupabase()
    .from("analyses")
    .select("id,title,updated_at,project_id")
    .order("updated_at", { ascending: false })
    .limit(60);

  if (error) fail(error);

  return (data ?? []) as ConversationSummary[];
}

export async function loadConversation(analysisId: string): Promise<{
  turns: ChatTurn[];
  files: StoredFile[];
}> {
  const supabase = getSupabase();

  const [runs, links] = await Promise.all([
    supabase
      .from("analysis_runs")
      .select("id,prompt,result,model,created_at")
      .eq("analysis_id", analysisId)
      .order("created_at", { ascending: true }),
    supabase
      .from("analysis_files")
      .select("files(id,name,file_type,size_bytes,storage_path,project_id,created_at)")
      .eq("analysis_id", analysisId),
  ]);

  if (runs.error) fail(runs.error);
  if (links.error) fail(links.error);

  const files = ((links.data ?? []) as unknown as LinkedFileRow[])
    .map((row) => row.files)
    .filter((file): file is NonNullable<LinkedFileRow["files"]> => Boolean(file))
    .map((file) => ({ ...file, project_name: null }));

  return { turns: (runs.data ?? []) as ChatTurn[], files };
}

/** Adds a question and answer to an existing conversation. */
export async function addTurn(input: {
  analysisId: string;
  fileIds: string[];
  prompt: string;
  result: string;
  model: string | null;
  results?: AnalysisResultInput[];
}): Promise<{ resultsWarning: string | null }> {
  const supabase = getSupabase();

  if (input.fileIds.length) {
    const links = await supabase.from("analysis_files").upsert(
      input.fileIds.map((file_id) => ({
        analysis_id: input.analysisId,
        file_id,
      })),
      { onConflict: "analysis_id,file_id", ignoreDuplicates: true }
    );

    if (links.error) fail(links.error);
  }

  const run = await supabase
    .from("analysis_runs")
    .insert({
      analysis_id: input.analysisId,
      prompt: input.prompt,
      result: input.result,
      model: input.model,
    })
    .select("id")
    .single();

  if (run.error || !run.data) {
    fail(run.error ?? { message: "Could not save the analysis result." });
  }

  const touched = await supabase
    .from("analyses")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", input.analysisId);

  if (touched.error) fail(touched.error);

  const resultsWarning = await saveRunResults(
    input.analysisId,
    run.data.id as string,
    input.results ?? []
  );

  return { resultsWarning };
}

export async function deleteConversation(analysisId: string) {
  // Runs and file links are removed automatically; the files themselves stay in My Files.
  const { error } = await getSupabase().from("analyses").delete().eq("id", analysisId);
  if (error) fail(error);
}

/** Downloads a stored file back into the browser so follow-up questions can re-send it. */
export async function downloadStoredFile(file: StoredFile): Promise<File> {
  const { data, error } = await getSupabase().storage.from(BUCKET).download(file.storage_path);

  if (error || !data) {
    throw new Error(`Could not load ${file.name}: ${error?.message ?? "file not found"}`);
  }

  return new File([data], file.name, {
    type: data.type || "application/octet-stream",
    lastModified: new Date(file.created_at).getTime(),
  });
}

/**
 * Puts a conversation (and any of its files that are not in a project yet)
 * into a project. Pass null to take it out of its project.
 */
export async function assignConversationToProject(
  analysisId: string,
  projectId: string | null
) {
  const supabase = getSupabase();

  const updated = await supabase
    .from("analyses")
    .update({ project_id: projectId })
    .eq("id", analysisId);

  if (updated.error) fail(updated.error);

  if (!projectId) return;

  const links = await supabase
    .from("analysis_files")
    .select("file_id")
    .eq("analysis_id", analysisId);

  if (links.error) fail(links.error);

  const fileIds = ((links.data ?? []) as { file_id: string }[]).map((row) => row.file_id);

  if (fileIds.length) {
    const moved = await supabase
      .from("files")
      .update({ project_id: projectId })
      .in("id", fileIds)
      .is("project_id", null);

    if (moved.error) fail(moved.error);
  }
}

// -------------------------------------------------------------------- folders

export type FileFolder = {
  id: string;
  name: string;
  created_at: string;
};

export async function listFolders(): Promise<FileFolder[]> {
  const { data, error } = await getSupabase()
    .from("file_folders")
    .select("id,name,created_at")
    .order("name", { ascending: true });

  if (error) fail(error);

  return (data ?? []) as FileFolder[];
}

export async function createFolder(name: string): Promise<string> {
  const clean = name.trim().slice(0, 80);

  if (!clean) throw new Error("Type a folder name first.");

  const { data, error } = await getSupabase()
    .from("file_folders")
    .insert({ name: clean })
    .select("id")
    .single();

  if (error || !data) {
    if ((error as { code?: string } | null)?.code === "23505") {
      throw new Error(`A folder called "${clean}" already exists.`);
    }
    fail(error ?? { message: "Could not create the folder." });
  }

  return data.id as string;
}

export async function renameFolder(id: string, name: string) {
  const clean = name.trim().slice(0, 80);

  if (!clean) throw new Error("The folder name cannot be empty.");

  const { error } = await getSupabase().from("file_folders").update({ name: clean }).eq("id", id);

  if (error) {
    if ((error as { code?: string }).code === "23505") {
      throw new Error(`A folder called "${clean}" already exists.`);
    }
    fail(error);
  }
}

/** Deleting a folder keeps its files: they move back to Unfiled. */
export async function deleteFolder(id: string) {
  const { error } = await getSupabase().from("file_folders").delete().eq("id", id);
  if (error) fail(error);
}

/** Moves files into a folder, or back to Unfiled when folderId is null. */
export async function moveFilesToFolder(fileIds: string[], folderId: string | null) {
  if (!fileIds.length) return;

  const { error } = await getSupabase()
    .from("files")
    .update({ folder_id: folderId })
    .in("id", fileIds);

  if (error) fail(error);
}
// ------------------------------------------------------- saved analyses

export type AnalysisSummary = {
  id: string;
  title: string;
  updated_at: string;
  project_id: string | null;
  project_name: string | null;
  run_count: number;
  result_count: number;
  file_count: number;
  report_count: number;
};

export type AnalysisDetail = {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  project_name: string | null;
  runs: { id: string; prompt: string; result: string; model: string | null; created_at: string }[];
  files: { id: string; name: string; file_type: string; size_bytes: number; created_at: string }[];
  results: {
    id: string;
    result_type: string;
    result_data: Record<string, unknown>;
    created_at: string;
  }[];
};

/** Counts how many rows in a table belong to each analysis. */
function countByAnalysis(rows: { analysis_id: string | null }[] | null): Map<string, number> {
  const counts = new Map<string, number>();

  for (const row of rows ?? []) {
    if (row.analysis_id) counts.set(row.analysis_id, (counts.get(row.analysis_id) ?? 0) + 1);
  }

  return counts;
}

export async function listAnalyses(): Promise<AnalysisSummary[]> {
  const supabase = getSupabase();

  const [analyses, projects, runs, results, files, sources] = await Promise.all([
    supabase
      .from("analyses")
      .select("id,title,updated_at,project_id")
      .order("updated_at", { ascending: false })
      .limit(200),
    supabase.from("projects").select("id,name"),
    supabase.from("analysis_runs").select("analysis_id"),
    supabase.from("analysis_results").select("analysis_id"),
    supabase.from("analysis_files").select("analysis_id"),
    supabase.from("report_sources").select("analysis_id,report_id"),
  ]);

  for (const result of [analyses, projects, runs, results, files, sources]) {
    if (result.error) fail(result.error);
  }

  const runCounts = countByAnalysis(runs.data as { analysis_id: string }[] | null);
  const resultCounts = countByAnalysis(results.data as { analysis_id: string }[] | null);
  const fileCounts = countByAnalysis(files.data as { analysis_id: string }[] | null);

  // A report can use an analysis more than once, so count distinct reports per analysis.
  const reportsByAnalysis = new Map<string, Set<string>>();

  for (const row of (sources.data ?? []) as { analysis_id: string; report_id: string }[]) {
    const set = reportsByAnalysis.get(row.analysis_id) ?? new Set<string>();
    set.add(row.report_id);
    reportsByAnalysis.set(row.analysis_id, set);
  }

  const projectNames = new Map(
    ((projects.data ?? []) as { id: string; name: string }[]).map((item) => [item.id, item.name])
  );

  return ((analyses.data ?? []) as {
    id: string;
    title: string;
    updated_at: string;
    project_id: string | null;
  }[]).map((row) => ({
    id: row.id,
    title: row.title,
    updated_at: row.updated_at,
    project_id: row.project_id,
    project_name: row.project_id ? projectNames.get(row.project_id) ?? null : null,
    run_count: runCounts.get(row.id) ?? 0,
    result_count: resultCounts.get(row.id) ?? 0,
    file_count: fileCounts.get(row.id) ?? 0,
    report_count: reportsByAnalysis.get(row.id)?.size ?? 0,
  }));
}

export async function getAnalysisDetail(analysisId: string): Promise<AnalysisDetail> {
  const supabase = getSupabase();

  const [analysis, runs, links, results] = await Promise.all([
    supabase
      .from("analyses")
      .select("id,title,created_at,updated_at,project_id,projects(name)")
      .eq("id", analysisId)
      .single(),
    supabase
      .from("analysis_runs")
      .select("id,prompt,result,model,created_at")
      .eq("analysis_id", analysisId)
      .order("created_at", { ascending: true }),
    supabase
      .from("analysis_files")
      .select("files(id,name,file_type,size_bytes,created_at)")
      .eq("analysis_id", analysisId),
    supabase
      .from("analysis_results")
      .select("id,result_type,result_data,created_at")
      .eq("analysis_id", analysisId)
      .order("created_at", { ascending: true }),
  ]);

  for (const result of [analysis, runs, links, results]) {
    if (result.error) fail(result.error);
  }

  if (!analysis.data) throw new Error("This analysis could not be found.");

  const row = analysis.data as unknown as {
    id: string;
    title: string;
    created_at: string;
    updated_at: string;
    projects: { name: string } | null;
  };

  const files = ((links.data ?? []) as unknown as { files: StoredFile | null }[])
    .map((item) => item.files)
    .filter((file): file is StoredFile => Boolean(file))
    .map((file) => ({
      id: file.id,
      name: file.name,
      file_type: file.file_type,
      size_bytes: file.size_bytes,
      created_at: file.created_at,
    }));

  return {
    id: row.id,
    title: row.title,
    created_at: row.created_at,
    updated_at: row.updated_at,
    project_name: row.projects?.name ?? null,
    runs: (runs.data ?? []) as AnalysisDetail["runs"],
    files,
    results: (results.data ?? []) as AnalysisDetail["results"],
  };
}