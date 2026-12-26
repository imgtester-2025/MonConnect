/** The copy of the defibrillator list kept on the phone. */
import type { Tiles, Town } from "@/lib/live-map";
import type { HelpPlace, Spot } from "@/lib/local-help";

export interface DefibData {
  places: HelpPlace[];
  towns: Town[];
  tiles: Tiles | null;
}

// ---------------------------------------------------------------------------
// The copy kept on the phone, so the list and distances still work with no signal. It holds the
// public list only, never the reader's position.
// ---------------------------------------------------------------------------
export const SAVED_KEY = "mc-defibrillators";

export interface SavedDefibs extends DefibData {
  savedAt: string;
}

const isSpot = (x: unknown): x is Spot =>
  typeof x === "object" && x !== null && Number.isFinite((x as Spot).lat) && Number.isFinite((x as Spot).lon);

export function parseSaved(raw: string | null): SavedDefibs | null {
  try {
    const v = JSON.parse(raw ?? "null") as SavedDefibs | null;
    if (!v || Number.isNaN(Date.parse(v.savedAt)) || !Array.isArray(v.places) || !v.places.length || !Array.isArray(v.towns)) return null;
    if (!v.places.every((p) => isSpot(p) && typeof p.details === "object" && p.details !== null) || !v.towns.every(isSpot)) return null;
    return v;
  } catch {
    return null;
  }
}

export function readSaved(): SavedDefibs | null {
  try {
    return parseSaved(window.localStorage.getItem(SAVED_KEY));
  } catch {
    return null;
  }
}

export function writeSaved(data: DefibData): void {
  try {
    window.localStorage.setItem(SAVED_KEY, JSON.stringify({ ...data, savedAt: new Date().toISOString() }));
  } catch {
    // Storage is full or blocked: the page still works while there is a signal.
  }
}
