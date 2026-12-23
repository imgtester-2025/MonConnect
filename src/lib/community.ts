/** Helpers for the Communities pages. */

export interface CommunitySummary {
  slug: string;
  name_en: string;
  name_cy: string;
  wards: { name_en: string; name_cy: string }[];
}

/** A town, village or hamlet filed under a community. */
export interface CommunityPlace {
  name_en: string;
  name_cy: string;
  aliases: string[];
}

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");

const namesOf = (p: CommunityPlace) => [p.name_en, p.name_cy, ...p.aliases];
const inLocale = (p: { name_en: string; name_cy: string }, locale: string) => (locale === "cy" ? p.name_cy : p.name_en);

/** The places inside a community, A to Z, without one that only repeats its name; `found` marks search matches. */
export function placesIn(c: CommunitySummary, places: CommunityPlace[], query: string, locale: string): { name: string; found: boolean }[] {
  const q = fold(query);
  return places
    .filter((p) => fold(inLocale(p, locale)) !== fold(inLocale(c, locale)))
    .map((p) => ({ name: inLocale(p, locale), found: q !== "" && namesOf(p).some((n) => fold(n).includes(q)) }))
    .sort((a, b) => a.name.localeCompare(b.name, locale));
}

/** Every town and village A to Z, each with the community that serves it (null when it has the same name). */
export function placeIndex(list: CommunitySummary[], places: Record<string, CommunityPlace[]>, locale: string): { name: string; community: string | null; slug: string }[] {
  return list
    .flatMap((c) => (places[c.slug] ?? []).map((p) => {
      const [name, community] = [inLocale(p, locale), inLocale(c, locale)];
      return { name, community: fold(name) === fold(community) ? null : community, slug: c.slug };
    }))
    .sort((a, b) => a.name.localeCompare(b.name, locale));
}

/** Matches a community by its English or Welsh name, or by a town or village inside it. */
export function matchCommunities<T extends CommunitySummary>(list: T[], query: string, places: Record<string, CommunityPlace[]> = {}): T[] {
  const q = fold(query);
  if (!q) return list;
  return list.filter((c) => [c.name_en, c.name_cy, ...(places[c.slug] ?? []).flatMap(namesOf)].some((n) => fold(n).includes(q)));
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
