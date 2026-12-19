"""
Adds folder support to lib/db.ts: folder functions, the folder field on files, and an optional
folder when uploading. Run once from frontend/lib:  python apply_folder_db.py
"""

from pathlib import Path
import sys

path = Path(__file__).resolve().parent / "db.ts"

if not path.exists():
    sys.exit("db.ts was not found. Run this from frontend/lib.")

text = path.read_text(encoding="utf-8")

if "listFolders" in text:
    sys.exit("Folder support is already in db.ts. Nothing was written.")


def replace_once(source: str, old: str, new: str, label: str) -> str:
    count = source.count(old)

    if count != 1:
        sys.exit(f"{label}: found {count} times (needs 1). Nothing was written. Send db.ts to the assistant.")

    return source.replace(old, new)


text = replace_once(
    text,
    "  project_name: string | null;\n  created_at: string;\n};\n\nexport type Overview",
    "  project_name: string | null;\n  folder_id?: string | null;\n  created_at: string;\n};\n\nexport type Overview",
    "StoredFile type",
)

text = replace_once(
    text,
    "  project_id: string | null;\n  created_at: string;\n  projects: { name: string } | null;\n};",
    "  project_id: string | null;\n  folder_id: string | null;\n  created_at: string;\n  projects: { name: string } | null;\n};",
    "FileRow type",
)

text = replace_once(
    text,
    '      "id,name,file_type,size_bytes,storage_path,project_id,created_at,projects(name)"\n',
    '      "id,name,file_type,size_bytes,storage_path,project_id,folder_id,created_at,projects(name)"\n',
    "file select",
)

text = replace_once(
    text,
    "    project_name: row.projects?.name ?? null,\n",
    "    project_name: row.projects?.name ?? null,\n    folder_id: row.folder_id,\n",
    "file mapping",
)

text = replace_once(
    text,
    "  onSaved: (key: string, fileId: string) => void\n) {\n",
    "  onSaved: (key: string, fileId: string) => void,\n  folderId: string | null = null\n) {\n",
    "storeFiles signature",
)

text = replace_once(
    text,
    "        project_id: projectId,\n      })\n",
    "        project_id: projectId,\n        folder_id: folderId,\n      })\n",
    "storeFiles insert",
)

text = text.rstrip("\n") + """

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
"""

path.write_text(text, encoding="utf-8")
print("db.ts updated: folders, folder moves, and folder uploads are available.")