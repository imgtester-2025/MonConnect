/** Helpers for the live maps: which place to head for, how far, which way, and where the reader is. */
import { isIos } from "@/lib/install";
import { metresBetween, type Spot } from "@/lib/local-help";

/** Beyond this the position is too rough to trust a distance, in metres. */
export const POOR_ACCURACY_M = 100;
/** This close, with a good position, the place should be in sight. */
export const ARRIVED_M = 30;
/** Another place has to be this much closer before the map changes its mind. */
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
 * The place to point at when the reader hasn't picked one: the nearest, but without flipping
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

/** Where directions go: the spot, or a postal address when that is more exact than the spot. */
export interface Destination extends Spot {
  destination?: string;
}
const target = (to: Destination) => to.destination ?? `${to.lat.toFixed(6)},${to.lon.toFixed(6)}`;

export function googleMapsUrl(to: Destination, mode: TravelMode): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(target(to))}&travelmode=${mode}&dir_action=navigate`;
}

/** Apple changed its map links in iOS 18.4; older iPhones only know the earlier form. */
function appleMapsUrl(to: Destination, mode: TravelMode, userAgent: string): string {
  const at = to.destination ? encodeURIComponent(to.destination) : target(to);
  const [, major, minor] = /OS (\d+)_(\d+)/.exec(userAgent) ?? [];
  const older = major !== undefined && (Number(major) < 18 || (Number(major) === 18 && Number(minor) < 4));
  return older
    ? `https://maps.apple.com/?daddr=${at}&dirflg=${mode === "walking" ? "w" : "d"}`
    : `https://maps.apple.com/directions?destination=${at}&mode=${mode}`;
}

/** Turn-by-turn directions from where the phone is, in the maps app the phone is sure to have. */
export function navigateUrl(to: Destination, mode: TravelMode, userAgent: string, maxTouchPoints = 0): string {
  return isIos(userAgent, maxTouchPoints) ? appleMapsUrl(to, mode, userAgent) : googleMapsUrl(to, mode);
}

/** The town or village closest to the reader, for the "You are here" line. */
export function closestTown<T extends Spot>(at: Spot, towns: T[]): { town: T; metres: number } | null {
  let best: { town: T; metres: number } | null = null;
  for (const town of towns) {
    const metres = metresBetween(at, town);
    if (!best || metres < best.metres) best = { town, metres };
  }
  return best;
}

/** Pixels to move each marker by, so places at exactly the same spot (often a shared postcode) can each be tapped. */
export function spreadPins(pins: Spot[]): [number, number][] {
  const groups = new Map<string, number>();
  const keys = pins.map((p) => `${p.lat},${p.lon}`);
  for (const k of keys) groups.set(k, (groups.get(k) ?? 0) + 1);
  const seen = new Map<string, number>();
  return keys.map((k) => {
    const n = groups.get(k)!;
    if (n === 1) return [0, 0];
    const i = seen.get(k) ?? 0;
    seen.set(k, i + 1);
    const angle = (2 * Math.PI * i) / n;
    const radius = Math.max(18, n * 6);
    return [Math.round(Math.cos(angle) * radius), Math.round(Math.sin(angle) * radius)];
  });
}
