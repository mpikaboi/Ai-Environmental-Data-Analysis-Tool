/**
 * Hands the Data Explorer's prepared data to the chat. The explorer saves it when the user
 * presses "Back to chat"; the chat takes it once, when it opens, and offers it as an
 * attachment the user can switch on or off before asking a question.
 */

export type ExplorerPart = {
  title: string;
  text: string;
  rows_total: number;
  rows_included: number;
  truncated: boolean;
};

export type ExplorerAttachment = {
  fileName: string;
  sheet: string;
  createdAt: string;
  parts: ExplorerPart[];
};

const KEY = "geo.explorer.attachment";

export function saveExplorerAttachment(attachment: ExplorerAttachment): void {
  if (typeof window === "undefined") return;
  window.sessionStorage.setItem(KEY, JSON.stringify(attachment));
}

/** Returns the saved attachment and clears it, so it is offered once. */
export function takeExplorerAttachment(): ExplorerAttachment | null {
  if (typeof window === "undefined") return null;

  const raw = window.sessionStorage.getItem(KEY);
  window.sessionStorage.removeItem(KEY);

  if (!raw) return null;

  try {
    return JSON.parse(raw) as ExplorerAttachment;
  } catch {
    return null;
  }
}

/** One attached part in the chat. Items accumulate across Back to chat visits. */
export type ExplorerItem = ExplorerPart & { id: string; source: string; on: boolean };