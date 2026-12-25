/** Helpers for the live defibrillator map: which one to head for, how far, which way, and the copy kept for no signal. */
import { isIos } from "@/lib/install";
import type { HelpPlace, Spot } from "@/lib/local-help";

/** Beyond this the position is too rough to trust a distance, in metres. */
export const POOR_ACCURACY_M = 100;
/** This close, with a good position, the cabinet should be in sight. */
export const ARRIVED_M = 30;
/** Another defibrillator has to be this much closer before the map changes its mind. */
const SWITCH_M = 50;

export interface Town extends Spot {
  slug: string;
  name_en: string;
  name_cy: string;
}
export interface Tiles {
  url: string;
  attribution: string;
}
export interface DefibData {
  places: HelpPlace[];
  towns: Town[];
  tiles: Tiles | null;
}

export const directions = ["n", "ne", "e", "se", "s", "sw", "w", "nw"] as const;
export type Direction = (typeof directions)[number];

/** Compass direction from one spot to another. */
export function directionTo(from: Spot, to: Spot): Direction {
  const rad = Math.PI / 180;
  const dLon = (to.lon - from.lon) * rad;
  const y = Math.sin(dLon) * Math.cos(to.lat * rad);
  const x = Math.cos(from.lat * rad) * Math.sin(to.lat * rad) - Math.sin(from.lat * rad) * Math.cos(to.lat * rad) * Math.cos(dLon);
  const degrees = (Math.atan2(y, x) / rad + 360) % 360;
  return directions[Math.round(degrees / 45) % 8];
}

/**
 * The defibrillator to point at when the reader hasn't picked one: the nearest, but without flipping
 * between two at similar distances as the phone's position wobbles.
 */
export function followNearest(current: string | null, sorted: { id: string; metres: number | null }[], accuracy: number): string | null {
  const [best] = sorted;
  if (!best || best.metres === null) return null;
  const now = sorted.find((p) => p.id === current);
  if (!now || now.metres === null) return best.id;
  return now.metres - best.metres > Math.max(SWITCH_M, accuracy) ? best.id : now.id;
}

export type TravelMode = "walking" | "driving";

export function googleMapsUrl(to: Spot, mode: TravelMode): string {
  const at = `${to.lat.toFixed(6)},${to.lon.toFixed(6)}`;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(at)}&travelmode=${mode}&dir_action=navigate`;
}

/** Apple changed its map links in iOS 18.4; older iPhones only know the earlier form. */
function appleMapsUrl(to: Spot, mode: TravelMode, userAgent: string): string {
  const at = `${to.lat.toFixed(6)},${to.lon.toFixed(6)}`;
  const [, major, minor] = /OS (\d+)_(\d+)/.exec(userAgent) ?? [];
  const older = major !== undefined && (Number(major) < 18 || (Number(major) === 18 && Number(minor) < 4));
  return older
    ? `https://maps.apple.com/?daddr=${at}&dirflg=${mode === "walking" ? "w" : "d"}`
    : `https://maps.apple.com/directions?destination=${at}&mode=${mode}`;
}

/** Turn-by-turn directions from where the phone is, in the maps app the phone is sure to have. */
export function navigateUrl(to: Spot, mode: TravelMode, userAgent: string, maxTouchPoints = 0): string {
  return isIos(userAgent, maxTouchPoints) ? appleMapsUrl(to, mode, userAgent) : googleMapsUrl(to, mode);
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
