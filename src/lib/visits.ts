import { isLocale, type Dictionary, type Locale } from "@/lib/i18n";
import type { PlaceType } from "@/lib/places";
import { moduleRoutes } from "@/lib/routes";

/** Visitor counting. Nothing here is stored on the visitor's device except a wish not to be counted. */

export const visitSources = ["direct", "facebook", "instagram", "google", "search", "social", "site", "app"] as const;
export type VisitSource = (typeof visitSources)[number];
export const visitDevices = ["phone", "tablet", "computer"] as const;
export type VisitDevice = (typeof visitDevices)[number];

/** How often an open page says it is still there. The database counts anyone heard from in the last two minutes as here now. */
export const VISIT_BEAT_MS = 45_000;
/** Coming back to a page left open for this long starts a new visit. */
export const VISIT_GAP_MS = 30 * 60_000;

/** Set when a visitor asks not to be counted. */
export const VISIT_OPT_OUT_KEY = "mc-no-count";

/** The page's section, or null where visits aren't counted. Never includes which item was opened or what was searched for. */
export function visitPage(pathname: string): { page: string; language: Locale } | null {
  const [, language, section] = pathname.split("/");
  if (!isLocale(language) || section === "admin") return null;
  return { page: section || "home", language };
}

export function visitPageLabel(t: Dictionary, page: string): string {
  if (page === "home") return t.nav.home;
  const route = moduleRoutes.find((r) => r.slug === page);
  if (route) return t.modules[route.key].title;
  const pages: Record<string, string> = t.visitors.pages;
  return pages[page] ?? pages.other;
}

const host = (url: string) => {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
};
const isOn = (name: string, ...domains: string[]) => domains.some((d) => name === d || name.endsWith(`.${d}`));

/** Where a visit came from, as a kind of place only. The address itself is never sent. */
export function visitSource({ referrer, search, userAgent, standalone }: { referrer: string; search: string; userAgent: string; standalone: boolean }): VisitSource {
  if (standalone) return "app";
  const from = host(referrer);
  if (isOn(from, "instagram.com") || /\bInstagram\b/.test(userAgent)) return "instagram";
  if (isOn(from, "facebook.com", "fb.com", "messenger.com") || /\bFBA[NV]\b/.test(userAgent) || new URLSearchParams(search).has("fbclid")) return "facebook";
  if (/^(www\.)?google\.[a-z.]+$/.test(from) || from === "com.google.android.googlequicksearchbox") return "google";
  if (isOn(from, "bing.com", "duckduckgo.com", "ecosia.org", "yahoo.com", "qwant.com", "startpage.com") || from === "search.brave.com") return "search";
  if (isOn(from, "t.co", "x.com", "twitter.com", "linkedin.com", "lnkd.in", "reddit.com", "nextdoor.com", "nextdoor.co.uk", "threads.net", "threads.com", "tiktok.com", "youtube.com", "bsky.app", "pinterest.com", "whatsapp.com")) return "social";
  return from ? "site" : "direct";
}

// The bare address sends people on to /en/ or /cy/, which would hide where they came from, so it passes the kind of
// place along in the new address. The counter takes it off again.
const HANDOVER = "#from=";
export const handoverHash = (source: VisitSource) => `${HANDOVER}${source}`;
export function handedOver(hash: string): VisitSource | null {
  const value = hash.startsWith(HANDOVER) ? hash.slice(HANDOVER.length) : "";
  return visitSources.find((s) => s === value) ?? null;
}

/** A reload, or a link within the site that loads the whole page, carries on the visit already counted. */
export function carriesOn(navigation: string | undefined, referrer: string, ownHost: string): boolean {
  return navigation === "reload" || navigation === "back_forward" || (referrer !== "" && host(referrer) === ownHost.toLowerCase());
}

/** The browser's own "don't track me" settings, or the choice made on the privacy page. */
export function asksNotToBeCounted(nav: { doNotTrack?: string | null; globalPrivacyControl?: boolean }, choice: string | null): boolean {
  return choice === "1" || nav.doNotTrack === "1" || nav.globalPrivacyControl === true;
}

export interface VisitTotals { visits: number; views: number }
export interface VisitRow { value: string; total: number }
export interface VisitorStatistics {
  generated_at: string;
  today: string;
  since: string | null;
  now: number;
  now_pages: VisitRow[];
  periods: Record<"today" | "yesterday" | "week" | "month", VisitTotals>;
  chart: ({ at: string } & VisitTotals)[];
  breakdown: Partial<Record<"page" | "source" | "country" | "device" | "language", VisitRow[]>>;
}

/** Clicks through to businesses' own websites (Admin → Visitors → Clicks to businesses). */
export interface LinkClicks {
  since: string | null;
  total: number;
  kinds: Partial<Record<"website" | "booking" | "advert", number>>;
  types: { name_en: string | null; name_cy: string | null; place_type: PlaceType | null; total: number; listed: number }[];
  businesses: { name: string; slug: string | null; place_id: string | null; type_en: string | null; type_cy: string | null; place_type: PlaceType | null; total: number }[];
}

/** A country's name from its two-letter code. Browsers without Welsh names give the English one. */
export function countryName(code: string, language: Locale, unknown: string): string {
  if (!/^[A-Z]{2}$/.test(code)) return unknown;
  return new Intl.DisplayNames(language === "cy" ? ["cy", "en-GB"] : "en-GB", { type: "region" }).of(code) ?? code;
}

/** The top of the chart: the next round number up, so the gridline labels are whole. */
export function chartTop(values: readonly number[]): number {
  const most = Math.max(...values, 0);
  if (most <= 4) return 4;
  const size = 10 ** Math.floor(Math.log10(most));
  return [1, 2, 4, 6, 8, 10].map((n) => n * size).find((n) => n >= most && n % 2 === 0) ?? most;
}
