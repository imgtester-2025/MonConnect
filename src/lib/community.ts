/** Helpers for the Communities pages. */

export interface CommunitySummary {
  slug: string;
  name_en: string;
  name_cy: string;
  wards: { name_en: string; name_cy: string }[];
}

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Matches a community by its English or Welsh name, or by a town or village inside it. */
export function matchCommunities<T extends CommunitySummary>(list: T[], query: string, places: Record<string, string[]> = {}): T[] {
  const q = fold(query);
  if (!q) return list;
  return list.filter((c) => [c.name_en, c.name_cy, ...(places[c.slug] ?? [])].some((n) => fold(n).includes(q)));
}

/** Distance for display: one decimal under 10 km, whole kilometres above. */
export function formatKm(metres: number, locale: string): string {
  const km = metres / 1000;
  return new Intl.NumberFormat(locale === "cy" ? ["cy-GB", "en-GB"] : "en-GB", { maximumFractionDigits: km < 10 ? 1 : 0 }).format(km);
}

/** True when an imported record is older than the configured number of days. */
export function isStale(checkedAt: string | null | undefined, days: number, now: Date = new Date()): boolean {
  if (!checkedAt) return true;
  return now.getTime() - new Date(checkedAt).getTime() > days * 86_400_000;
}

export function osmMapLink(lat: number, lon: number): string {
  return `https://www.openstreetmap.org/?mlat=${lat.toFixed(5)}&mlon=${lon.toFixed(5)}#map=16/${lat.toFixed(5)}/${lon.toFixed(5)}`;
}

export const COUNTY_COUNCIL_URL = "https://www.anglesey.gov.wales";
export const TRAVELINE_URL = "https://www.traveline.cymru";
export const NORTH_WALES_POLICE_URL = "https://www.northwales.police.uk";
