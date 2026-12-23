/** Helpers for the Local help page: helplines, nearby services and directions. */
import type { Locale } from "@/lib/i18n";
import { pointFromHex } from "@/lib/weather";

export const helpTopics = ["talk", "older", "money", "home", "safety"] as const;
export type HelpTopic = (typeof helpTopics)[number];
export const helpKinds = ["defibrillator", "food_bank", "advice", "pharmacy", "gp_surgery"] as const;
export type HelpKind = (typeof helpKinds)[number];
export const DEFIB_FINDER_URL = "https://www.defibfinder.uk/";

interface Notice {
  notice_en?: string | null;
  notice_cy?: string | null;
  notice_until?: string | null;
}
export interface HelpLine extends Notice {
  slug: string;
  topic: HelpTopic;
  name_en: string;
  name_cy: string;
  about_en: string;
  about_cy: string;
  telephone: string | null;
  text_number: string | null;
  hours_en: string | null;
  hours_cy: string | null;
  website: string | null;
  source_url: string;
  checked_at: string;
}

/** What a service's `details` may hold for the Local help page. */
export interface HelpDetails extends Notice {
  hours_en?: string;
  hours_cy?: string;
  note_en?: string;
  note_cy?: string;
  location_en?: string;
  location_cy?: string;
  indoor?: boolean;
  opening_hours?: string;
}
export interface HelpPlace {
  id: string;
  kind: HelpKind;
  name: string;
  name_cy: string | null;
  address: string | null;
  postcode: string | null;
  telephone: string | null;
  website: string | null;
  details: HelpDetails;
  source: string;
  source_url: string | null;
  checked_at: string;
  lat: number;
  lon: number;
}
export type HelpPlaceRow = Omit<HelpPlace, "lat" | "lon"> & { point: string | null };
export interface Spot {
  lat: number;
  lon: number;
}

export const helpPlaces = (rows: HelpPlaceRow[]): HelpPlace[] => rows.flatMap(({ point, ...r }) => {
  const at = pointFromHex(point);
  return at ? [{ ...r, ...at }] : [];
});

/** `key` in the reader's language, falling back to English. */
export function inLanguage(row: object, key: string, locale: Locale): string | null {
  const values = row as Record<string, unknown>;
  const v = (locale === "cy" && values[`${key}_cy`]) || values[`${key}_en`];
  return typeof v === "string" && v ? v : null;
}

/** A dated notice, such as Christmas closing, until it runs out (on the last day in the UK). */
export function currentNotice(row: Notice, locale: Locale, now: Date = new Date()): string | null {
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/London" }).format(now);
  if (row.notice_until && row.notice_until < today) return null;
  return inLanguage(row, "notice", locale);
}

/** Straight-line distance in metres. */
export function metresBetween(a: Spot, b: Spot): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/** The closest of a list of places, if any is within the limit. */
export function nearestWithin<T extends Spot>(from: Spot, list: T[], metres: number): T | null {
  const [best] = list.map((x) => ({ x, m: metresBetween(from, x) })).filter((r) => r.m <= metres).sort((a, b) => a.m - b.m);
  return best?.x ?? null;
}

/** Nearest first when we know where the reader is; otherwise by name. */
export function sortPlaces<T extends HelpPlace>(rows: T[], from: Spot | null): (T & { metres: number | null })[] {
  const out = rows.map((r) => ({ ...r, metres: from ? metresBetween(from, r) : null }));
  return out.sort((a, b) => (a.metres ?? 0) - (b.metres ?? 0) || a.name.localeCompare(b.name));
}

/**
 * Directions that start from where the phone is (no origin is given, so the maps app asks the
 * device). Hand-kept rows have a postal address that is more exact than their position.
 */
export function directionsUrl(p: { source: string; address: string | null; postcode: string | null; lat: number; lon: number }): string {
  const to = p.source === "manual" && p.address && p.postcode ? `${p.address}, ${p.postcode}` : `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(to)}`;
}

export const telLink = (n: string) => `tel:${n.replace(/[^0-9+]/g, "")}`;
