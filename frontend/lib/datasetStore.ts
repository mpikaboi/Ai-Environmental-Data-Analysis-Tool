"use client";

import { useSyncExternalStore } from "react";

/**
 * The dataset loaded for analytics and the chat. It is shared across pages, kept until it is
 * removed, and saved in session storage so it survives a page refresh in the same tab.
 * Only the file and sheet are kept; the cleaned rows are rebuilt by the backend.
 */
export type ActiveDataset = { fileId: string; fileName: string; sheet: string };

const KEY = "geoanalysis.activeDataset";

function readSaved(): ActiveDataset | null {
  if (typeof window === "undefined") return null;

  try {
    const raw = window.sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as ActiveDataset) : null;
  } catch {
    return null;
  }
}

function writeSaved(value: ActiveDataset | null) {
  if (typeof window === "undefined") return;

  try {
    if (value) window.sessionStorage.setItem(KEY, JSON.stringify(value));
    else window.sessionStorage.removeItem(KEY);
  } catch {
    /* storage can be full or blocked; the dataset still works for this page visit */
  }
}

let current: ActiveDataset | null = readSaved();
const listeners = new Set<() => void>();

export function setActiveDataset(next: ActiveDataset | null) {
  current = next;
  writeSaved(next);
  listeners.forEach((listener) => listener());
}

export function removeActiveDataset() {
  setActiveDataset(null);
}

export function getActiveDataset(): ActiveDataset | null {
  return current;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The loaded dataset. Any component that uses it re-renders when it changes. */
export function useActiveDataset(): ActiveDataset | null {
  return useSyncExternalStore(subscribe, getActiveDataset, () => null);
}