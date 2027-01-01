import type { CommunityBrief, EventOccurrence } from "@/lib/events";
import type { Dictionary } from "@/lib/i18n";
import type { JobCard } from "@/lib/jobs";
import type { ListingKind, ListingStatus, PriceType } from "@/lib/marketplace/model";
import type { PlaceType } from "@/lib/places";
import { mainNav, type NavItem } from "@/lib/routes";

/** The groups of results, in the order the page shows them. The same names as in public.site_search. */
export const searchSections = ["towns", "eat_drink", "visit", "sport", "events", "businesses", "freebay", "for_sale", "jobs"] as const;
export type SearchSection = (typeof searchSections)[number];

type Origin = "genuine" | "demo";
interface Named { name_en: string; name_cy: string }
export interface TownHit extends Named { slug: string; community: CommunityBrief }
export interface PlaceHit { id: string; type: PlaceType; name: string; name_cy: string | null; address: string | null; community: CommunityBrief | null; origin: Origin }
export type EventHit = Pick<EventOccurrence, "id" | "title_en" | "title_cy" | "occ_start" | "occ_end" | "all_day" | "venue_name" | "community" | "status" | "origin">;
export interface BusinessHit { slug: string; name: string; summary: string | null; category: Named | null; locality: Named | null; origin: Origin }
export interface ListingHit { id: string; kind: ListingKind; title: string; price_pence: number | null; price_type: PriceType | null; status: ListingStatus; locality: Named; origin: Origin }

export interface SearchHits {
  towns: TownHit;
  eat_drink: PlaceHit;
  visit: PlaceHit;
  sport: PlaceHit;
  events: EventHit;
  businesses: BusinessHit;
  freebay: ListingHit;
  for_sale: ListingHit;
  jobs: JobCard;
}
/** `total` is null for jobs: Adzuna's terms don't allow counting its adverts. */
export interface SearchGroup<T> { total: number | null; more?: boolean; rows: T[] }
export type SearchAnswer = { [K in SearchSection]?: SearchGroup<SearchHits[K]> } & { suggestions?: string[] };

export const minSearch = 2;

/** True while the database has more of a group than is on the page. */
export const hasMore = (g: SearchGroup<unknown>) => g.more ?? (g.total !== null && g.total > g.rows.length);

/** Adds the next few results to the end of a group. */
export function withMore<T>(shown: SearchGroup<T>, next: SearchGroup<T> | undefined): SearchGroup<T> {
  // Nothing further: what was there has gone since the first answer.
  if (!next) return { ...shown, total: shown.total === null ? null : shown.rows.length, more: false };
  return { ...next, rows: [...shown.rows, ...next.rows] };
}

/** The menu name of each group's section. Towns have none. */
export const sectionNav = {
  eat_drink: "eatDrink", visit: "places", sport: "sport", events: "whatsOn", businesses: "businesses", freebay: "freebay", for_sale: "forSale", jobs: "jobs",
} as const satisfies Record<Exclude<SearchSection, "towns">, keyof Dictionary["nav"]>;

/** The other things people search for that are a page rather than a record. Only searched, never shown. */
const pageWords: Record<string, string[]> = {
  travel: ["travel", "bus", "buses", "bws", "bysiau", "train", "trains", "tren", "trenau", "ferry", "ferries", "fferi", "timetable", "amserlen", "transport", "airport", "maes awyr", "britannia bridge", "pont britannia", "teithio"],
  cameras: ["camera", "cameras", "camerau", "webcam", "webcams", "traffic", "traffig", "a55"],
  "whats-on": ["whats on", "event", "events", "digwyddiad", "digwyddiadau", "beth sy mlaen"],
  places: ["things to do", "days out", "day out", "attractions", "atyniadau", "pethau iw gwneud"],
  "eat-drink": ["food", "restaurants", "eat", "bwyd", "bwytai"],
  "sport-leisure": ["sport", "sports", "leisure", "chwaraeon", "hamdden"],
  "for-sale": ["for sale", "ar werth", "second hand", "ail law", "classifieds"],
  freebay: ["free stuff", "free items", "freebie", "freebies", "give away", "am ddim"],
  jobs: ["job", "jobs", "work", "vacancy", "vacancies", "swydd", "swyddi", "gwaith"],
  updates: ["news", "newyddion", "updates"],
  "learn-welsh": ["learn welsh", "welsh lessons", "welsh classes", "dysgu cymraeg", "gwersi cymraeg", "cymraeg"],
  "local-help": ["food bank", "food banks", "banc bwyd", "banciau bwyd", "pharmacy", "chemist", "fferyllfa", "doctor", "doctors", "gp", "meddyg", "helpline", "llinell gymorth", "police", "heddlu", "benefits", "budd daliadau"],
  defibrillators: ["defibrillator", "defibrillators", "defib", "aed", "diffibriliwr", "diffibrilwyr"],
  "the-islander": ["islander", "ynyswr", "magazine", "magazines", "cylchgrawn", "cylchgronau"],
  help: ["contact", "cysylltu"],
  advertise: ["advertise", "advertising", "advert", "hysbysebu"],
  businesses: ["directory", "business", "businesses", "cyfeiriadur", "busnes", "busnesau"],
};

/** Plain letters, single spaces, no accents or apostrophes. Matches app.search_fold in the database. */
export const foldWords = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f'’‘`´]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export interface PageMatch { slug: string; name: string }
const menuName = (t: Dictionary, nav: NavItem["nav"]) =>
  nav === "localHelp" ? t.helpNear.title : nav === "islander" ? t.magazine.title : nav in t.nav ? t.nav[nav as keyof Dictionary["nav"]] : "";
const pages: readonly NavItem[] = mainNav.flatMap((e): readonly NavItem[] => ("items" in e ? e.items : [e])).filter((p) => !p.only || p.only === "islander");

/** Pages of the site a search is really asking for, such as Travel for "bus times". */
export function matchingPages(query: string, t: Dictionary): PageMatch[] {
  const q = foldWords(query);
  if (q.length < minSearch) return [];
  const asked = pages.map((p) => ({
    slug: p.slug,
    name: menuName(t, p.nav),
    words: (pageWords[p.slug] ?? []).filter((w) => ` ${q} `.includes(` ${w} `)),
  }));
  // The fullest wording wins: "food bank" is a request for help, not for "food".
  const fuller = (w: string) => asked.some((p) => p.words.some((x) => x !== w && ` ${x} `.includes(` ${w} `)));
  return asked
    .filter((p) => foldWords(p.name).startsWith(q) || p.words.some((w) => !fuller(w)))
    .map(({ slug, name }) => ({ slug, name }));
}
