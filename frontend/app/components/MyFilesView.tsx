"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  createFolder,
  deleteFile,
  deleteFolder,
  getFileUrl,
  listFiles,
  listFolders,
  moveFilesToFolder,
  renameFolder,
  storeFiles,
  type FileFolder,
  type StoredFile,
} from "../../lib/db";
import { Empty, Heading, dangerButton, formatDate, inputStyle, messageOf, muted, useLoad } from "./viewKit";
import { FileViewer } from "./FileViewer";
import { FileActionsMenu } from "./FileActionsMenu";
import { isTableFile } from "../../lib/dataExplorer";
import { isSectionFile } from "../../lib/sections";

const UPLOAD_TYPES = ".csv,.xlsx,.xls,.pdf,.docx,.doc,.txt,.json,.xml";

type Props = {
  ready: boolean;
  version: number;
  onAddFiles: () => void;
  onChanged: () => void;
  onAttachToChat: (file: StoredFile) => void;
  onOpenSections: (file: StoredFile) => void;
  onOpenExplorer: (file: StoredFile) => void;
};

type RowActions = {
  folders: FileFolder[];
  busy: boolean;
  onView: (file: StoredFile) => void;
  onDownload: (file: StoredFile) => void;
  onDelete: (file: StoredFile) => void;
  onMove: (file: StoredFile, folderId: string | null) => void;
  onAttachToChat: (file: StoredFile) => void;
  onOpenSections: (file: StoredFile) => void;
  onOpenExplorer: (file: StoredFile) => void;
  onChanged: () => void;
};

const labelStyle: CSSProperties = { color: "var(--muted)", fontSize: 9, letterSpacing: 1.3 };

const cardGrid: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))",
  gap: 14,
};

const sideMenu: CSSProperties = {
  position: "absolute",
  top: "100%",
  right: 0,
  zIndex: 30,
  minWidth: 230,
  display: "grid",
  gap: 4,
  padding: 6,
  borderRadius: 12,
  border: "1px solid var(--border)",
  boxShadow: "var(--modal-shadow)",
};

const crumbButton: CSSProperties = {
  background: "none",
  border: 0,
  padding: 0,
  color: "var(--accent-text)",
  cursor: "pointer",
  font: "inherit",
  fontSize: 12,
  fontWeight: 600,
};

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/** Hovering "Add file" opens a side menu. Inside a folder, "New folder" is not offered. */
function AddFileMenu({ onNewFolder, onUpload }: { onNewFolder?: () => void; onUpload: () => void }) {
  const [open, setOpen] = useState(false);

  return (
    <div style={{ position: "relative" }} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        className="primary-button"
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        ＋ Add file
      </button>

      {open && (
        <div role="menu" className="add-menu" style={sideMenu}>
          {onNewFolder && (
            <button
              type="button"
              role="menuitem"
              className="add-menu-item"
              onClick={() => {
                setOpen(false);
                onNewFolder();
              }}
            >
              <strong>New folder</strong>
              <small>Group related files together</small>
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            className="add-menu-item"
            onClick={() => {
              setOpen(false);
              onUpload();
            }}
          >
            <strong>Upload files</strong>
            <small>{onNewFolder ? "Add new files to My Files" : "Add new files to this folder"}</small>
          </button>
        </div>
      )}
    </div>
  );
}

function NewFolderForm({
  busy,
  onCreate,
  onCancel,
}: {
  busy: boolean;
  onCreate: (name: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");

  return (
    <form
      className="surface"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim()) onCreate(name);
      }}
      style={{ padding: 16, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}
    >
      <input
        autoFocus
        value={name}
        onChange={(event) => setName(event.target.value)}
        placeholder="Folder name, e.g. Borehole logs 2026"
        maxLength={80}
        aria-label="Folder name"
        style={{ ...inputStyle, flex: "1 1 240px" }}
      />
      <button className="primary-button" type="submit" disabled={busy || !name.trim()}>
        Create folder
      </button>
      <button className="secondary-button" type="button" onClick={onCancel}>
        Cancel
      </button>
    </form>
  );
}

function FolderCard({
  folder,
  count,
  onOpen,
  onDelete,
}: {
  folder: FileFolder;
  count: number;
  onOpen: () => void;
  onDelete: () => void;
}) {
  return (
    <div
      className="surface"
      style={{ padding: 16, display: "grid", gap: 14, alignContent: "space-between", minHeight: 128 }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
        <div className="file-type-icon" aria-hidden="true">
          ▤
        </div>
        <div style={{ minWidth: 0 }}>
          <strong style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {folder.name}
          </strong>
          <small style={muted}>
            {count} file{count === 1 ? "" : "s"} · created {formatDate(folder.created_at)}
          </small>
        </div>
      </div>

      <div style={{ display: "flex", gap: 8 }}>
        <button className="secondary-button" onClick={onOpen}>
          Open
        </button>
        <button className="secondary-button" style={dangerButton} onClick={onDelete}>
          Delete
        </button>
      </div>
    </div>
  );
}

function FileRow({ file, actions }: { file: StoredFile; actions: RowActions }) {
  return (
    <div className="dataset-row">
      <div className="file-type-icon">{file.file_type.replace(".", "").slice(0, 4).toUpperCase() || "FILE"}</div>

      <div className="dataset-info">
        <strong>{file.name}</strong>
        <small>
          {formatBytes(file.size_bytes)} · {file.project_name ?? "No project"} · {formatDate(file.created_at)}
        </small>
      </div>

      <select
        aria-label={`Folder for ${file.name}`}
        value={file.folder_id ?? ""}
        disabled={actions.busy}
        onChange={(event) => actions.onMove(file, event.target.value || null)}
        style={{ ...inputStyle, width: 150, padding: "6px 8px", fontSize: 11 }}
      >
        <option value="">Unfiled</option>
        {actions.folders.map((folder) => (
          <option key={folder.id} value={folder.id}>
            {folder.name}
          </option>
        ))}
      </select>

      <button className="secondary-button" onClick={() => actions.onView(file)}>
        View
      </button>

      {isTableFile(file.name) && (
        <button className="secondary-button" onClick={() => actions.onOpenExplorer(file)}>
          Explore data
        </button>
      )}

      {isSectionFile(file.name) && (
        <button className="secondary-button" onClick={() => actions.onOpenSections(file)}>
          Sections
        </button>
      )}

      <FileActionsMenu file={file} onAddToChat={() => actions.onAttachToChat(file)} onChanged={actions.onChanged} />

      <button className="secondary-button" onClick={() => actions.onDownload(file)}>
        Download
      </button>

      <button className="secondary-button" style={dangerButton} onClick={() => actions.onDelete(file)}>
        Delete
      </button>
    </div>
  );
}

export function MyFilesView({
  ready,
  version,
  onAddFiles,
  onChanged,
  onAttachToChat,
  onOpenSections,
  onOpenExplorer,
}: Props) {
  const filesState = useLoad(listFiles, ready, version);
  const foldersState = useLoad(listFolders, ready, version);

  const files = filesState.data ?? [];
  const folders = foldersState.data ?? [];

  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [choosing, setChoosing] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [viewing, setViewing] = useState<StoredFile | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const uploadRef = useRef<HTMLInputElement>(null);

  const open = folders.find((folder) => folder.id === openId) ?? null;

  // If the open folder disappears (deleted elsewhere), return to the root view.
  useEffect(() => {
    if (openId && foldersState.data && !open) setOpenId(null);
  }, [openId, foldersState.data, open]);

  const countIn = (folderId: string) => files.filter((file) => file.folder_id === folderId).length;
  const unfiled = files.filter((file) => !file.folder_id);
  const folderFiles = open ? files.filter((file) => file.folder_id === open.id) : [];

  async function run(action: () => Promise<unknown>, fallback: string) {
    setBusy(true);
    setError("");

    try {
      await action();
      onChanged();
    } catch (failure) {
      setError(messageOf(failure, fallback));
    } finally {
      setBusy(false);
    }
  }

  async function createNewFolder(name: string) {
    await run(async () => {
      await createFolder(name);
      setCreating(false);
    }, "Could not create the folder.");
  }

  async function saveRename(folder: FileFolder) {
    const next = renameValue.trim();

    if (!next) {
      setError("The folder name cannot be empty.");
      return;
    }

    if (next === folder.name) {
      setRenaming(false);
      return;
    }

    await run(async () => {
      await renameFolder(folder.id, next);
      setRenaming(false);
    }, "Could not rename the folder.");
  }

  async function removeFolder(folder: FileFolder) {
    const count = countIn(folder.id);
    const note = count
      ? `Its ${count} file${count === 1 ? " moves" : "s move"} back to Unfiled and ${count === 1 ? "is" : "are"} kept.`
      : "It is empty.";

    if (!window.confirm(`Delete the folder "${folder.name}"? ${note}`)) return;

    if (openId === folder.id) setOpenId(null);

    await run(() => deleteFolder(folder.id), "Could not delete the folder.");
  }

  function uploadInto(folderId: string | null, list: FileList) {
    const selected = Array.from(list);
    run(() => storeFiles(selected, null, () => undefined, folderId), "Could not upload the files.");
  }

  async function addPicked(folderId: string) {
    await run(async () => {
      await moveFilesToFolder(picked, folderId);
      setPicked([]);
      setChoosing(false);
    }, "Could not add the files to the folder.");
  }

  async function moveFile(file: StoredFile, folderId: string | null) {
    await run(() => moveFilesToFolder([file.id], folderId), "Could not move the file.");
  }

  async function downloadFile(file: StoredFile) {
    setError("");

    try {
      // The link is a short-lived signed URL that downloads the original file.
      window.location.assign(await getFileUrl(file));
    } catch (failure) {
      setError(messageOf(failure, "Could not download the file."));
    }
  }

  async function deleteOne(file: StoredFile) {
    if (!window.confirm(`Delete "${file.name}"? This cannot be undone.`)) return;

    await run(() => deleteFile(file), "Could not delete the file.");
  }

  const rowActions: RowActions = {
    folders,
    busy,
    onView: setViewing,
    onDownload: downloadFile,
    onDelete: deleteOne,
    onMove: moveFile,
    onAttachToChat,
    onOpenSections,
    onOpenExplorer,
    onChanged,
  };

  const loadError = filesState.error || foldersState.error;

  return (
    <div style={{ display: "grid", gap: 20 }}>
      <input
        ref={uploadRef}
        type="file"
        multiple
        accept={UPLOAD_TYPES}
        hidden
        onChange={(event) => {
          if (event.currentTarget.files?.length) uploadInto(open?.id ?? null, event.currentTarget.files);
          event.currentTarget.value = "";
        }}
      />

      {open ? (
        <Heading
          kicker="FOLDER"
          title={open.name}
          text="Files in this folder. Add files here, or move them in from your library."
          action={<AddFileMenu onUpload={() => uploadRef.current?.click()} />}
        />
      ) : (
        <Heading
          kicker="WORKSPACE"
          title="My Files"
          text="Your original datasets, kept exactly as uploaded."
          action={<AddFileMenu onNewFolder={() => setCreating(true)} onUpload={onAddFiles} />}
        />
      )}

      {open && (
        <nav aria-label="Breadcrumb" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: 12 }}>
          <button type="button" style={crumbButton} onClick={() => setOpenId(null)}>
            My Files
          </button>
          <span style={muted}>/</span>

          {renaming ? (
            <>
              <input
                autoFocus
                value={renameValue}
                onChange={(event) => setRenameValue(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") saveRename(open);
                  if (event.key === "Escape") setRenaming(false);
                }}
                maxLength={80}
                aria-label="Rename folder"
                style={{ ...inputStyle, width: 240, padding: "5px 9px", fontSize: 12 }}
              />
              <button className="primary-button" style={{ padding: "5px 10px", fontSize: 11 }} onClick={() => saveRename(open)} disabled={busy}>
                Save
              </button>
              <button className="secondary-button" style={{ padding: "5px 10px", fontSize: 11 }} onClick={() => setRenaming(false)}>
                Cancel
              </button>
            </>
          ) : (
            <strong>{open.name}</strong>
          )}

          <span style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
            {!renaming && (
              <button
                className="secondary-button"
                style={{ padding: "5px 10px", fontSize: 11 }}
                onClick={() => {
                  setRenameValue(open.name);
                  setRenaming(true);
                }}
              >
                Rename
              </button>
            )}
            <button
              className="secondary-button"
              style={{ ...dangerButton, padding: "5px 10px", fontSize: 11 }}
              onClick={() => removeFolder(open)}
            >
              Delete folder
            </button>
          </span>
        </nav>
      )}

      {(error || loadError) && (
        <div className="inline-error" role="alert">
          {error || loadError}
        </div>
      )}

      {(filesState.loading || foldersState.loading) && !filesState.data && <p style={muted}>Loading files…</p>}

      {/* ROOT: folders, then unfiled files */}

      {!open && filesState.data && (
        <>
          {creating && <NewFolderForm busy={busy} onCreate={createNewFolder} onCancel={() => setCreating(false)} />}

          <section style={{ display: "grid", gap: 12 }}>
            <span style={labelStyle}>FOLDERS</span>

            {folders.length === 0 ? (
              <p style={{ ...muted, margin: 0, fontSize: 12 }}>
                No folders yet. Hover ＋ Add file and choose New folder to create one.
              </p>
            ) : (
              <div style={cardGrid}>
                {folders.map((folder) => (
                  <FolderCard
                    key={folder.id}
                    folder={folder}
                    count={countIn(folder.id)}
                    onOpen={() => setOpenId(folder.id)}
                    onDelete={() => removeFolder(folder)}
                  />
                ))}
              </div>
            )}
          </section>

          <section style={{ display: "grid", gap: 12 }}>
            <span style={labelStyle}>UNFILED FILES ({unfiled.length})</span>

            <div className="surface" style={{ padding: "6px 20px 14px" }}>
              {unfiled.length === 0 ? (
                <Empty
                  title={files.length ? "Every file is in a folder" : "No files yet"}
                  text={files.length ? "Files you move out of folders appear here." : "Files you add are stored privately and listed here."}
                />
              ) : (
                unfiled.map((file) => <FileRow key={file.id} file={file} actions={rowActions} />)
              )}
            </div>
          </section>
        </>
      )}

      {/* FOLDER: add files, then the files inside */}

      {open && filesState.data && (
        <>
          <section className="surface" style={{ padding: 18, display: "grid", gap: 12 }}>
            <span style={labelStyle}>ADD FILES TO THIS FOLDER</span>

            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button className="primary-button" onClick={() => uploadRef.current?.click()} disabled={busy}>
                Upload new files
              </button>

              <button
                className="secondary-button"
                onClick={() => {
                  setChoosing((value) => !value);
                  setPicked([]);
                }}
                disabled={busy || unfiled.length === 0}
              >
                {choosing ? "Close library" : `Choose from library (${unfiled.length})`}
              </button>
            </div>

            {choosing && (
              <div style={{ display: "grid", gap: 8 }}>
                {unfiled.map((file) => (
                  <label key={file.id} style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 12 }}>
                    <input
                      type="checkbox"
                      checked={picked.includes(file.id)}
                      onChange={(event) =>
                        setPicked((previous) =>
                          event.target.checked
                            ? [...previous, file.id]
                            : previous.filter((id) => id !== file.id),
                        )
                      }
                    />
                    <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {file.name}
                    </span>
                    <small style={muted}>{formatBytes(file.size_bytes)}</small>
                  </label>
                ))}

                <div>
                  <button
                    className="primary-button"
                    onClick={() => addPicked(open.id)}
                    disabled={busy || picked.length === 0}
                  >
                    Add selected ({picked.length})
                  </button>
                </div>
              </div>
            )}
          </section>

          <section style={{ display: "grid", gap: 12 }}>
            <span style={labelStyle}>FILES IN THIS FOLDER ({folderFiles.length})</span>

            <div className="surface" style={{ padding: "6px 20px 14px" }}>
              {folderFiles.length === 0 ? (
                <Empty
                  title="This folder is empty"
                  text="Upload files here, or choose existing files from your library."
                />
              ) : (
                folderFiles.map((file) => <FileRow key={file.id} file={file} actions={rowActions} />)
              )}
            </div>
          </section>
        </>
      )}

      {viewing && <FileViewer file={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}
