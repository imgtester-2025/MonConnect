"use client";

import { useSyncExternalStore } from "react";

/** "My guide": places a visitor has saved. Kept only on their own device; no account needed. */
const KEY = "mc-guide";
export const guideLimit = 50;
const empty: string[] = [];
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Reads a saved list, ignoring anything that isn't a place id. */
export function parseGuide(raw: string | null): string[] {
  try {
    const v: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && uuid.test(x)))].slice(0, guideLimit) : [];
  } catch {
    return [];
  }
}
/** Newest first; a full guide stays as it is. */
export function toggled(ids: string[], id: string): string[] {
  if (ids.includes(id)) return ids.filter((x) => x !== id);
  return ids.length >= guideLimit ? ids : [id, ...ids];
}

let cache: { raw: string | null; ids: string[] } = { raw: null, ids: empty };
let memory: string | null = null; // used when the browser blocks storage
const listeners = new Set<() => void>();

function read(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return memory;
  }
}
function snapshot(): string[] {
  const raw = read();
  if (raw !== cache.raw) cache = { raw, ids: parseGuide(raw) };
  return cache.ids;
}
function write(ids: string[]) {
  memory = JSON.stringify(ids);
  try {
    window.localStorage.setItem(KEY, memory);
  } catch {
    // Storage is blocked: the guide lasts until this page is closed.
  }
  listeners.forEach((l) => l());
}
function subscribe(l: () => void) {
  listeners.add(l);
  window.addEventListener("storage", l);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", l);
  };
}

export function useGuide() {
  const ids = useSyncExternalStore(subscribe, snapshot, () => empty);
  return {
    ids,
    toggle: (id: string) => write(toggled(snapshot(), id)),
    remove: (gone: string[]) => write(snapshot().filter((x) => !gone.includes(x))),
  };
}
