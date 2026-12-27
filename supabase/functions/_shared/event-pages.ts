// What's On from organisers' own web pages. Each reader turns a listing page (and, where
// needed, the event pages it links to) into rows for feeds_ingest. No Deno APIs, so the
// unit tests share this file.
//
// Only facts are kept: title, date, venue, price and a link back to the organiser. Their
// descriptions and pictures are never copied unless the source's licence allows it.
import { decodeEntities, type IngestItem, type PlaceTerm, matchPlace, plainText, safeLink, zonedToUtc } from "./feeds.ts";

export interface PageItem extends IngestItem {
  price?: string | null;
  free?: boolean;
  category?: string | null;
}
export interface PageResult {
  items: PageItem[];
  skipped: number;
  /** True only when every listed event was read, so a missing one really has gone. */
  complete: boolean;
}
export type GetPage = (url: string) => Promise<string>;

/** Does robots.txt let this reader open the path? The longest matching rule wins, as in RFC 9309. */
export function robotsAllow(robots: string, path: string, agent = "monconnect-feeds"): boolean {
  const groups: { agents: string[]; rules: { allow: boolean; path: string }[] }[] = [];
  let open = false;
  for (const raw of robots.split(/\r?\n/)) {
    const m = raw.replace(/#.*/, "").match(/^\s*(user-agent|allow|disallow)\s*:\s*(.*?)\s*$/i);
    if (!m) continue;
    const key = m[1].toLowerCase();
    if (key === "user-agent") {
      if (!open) groups.push({ agents: [], rules: [] });
      groups[groups.length - 1].agents.push(m[2].toLowerCase());
      open = true;
    } else {
      open = false;
      if (groups.length && m[2]) groups[groups.length - 1].rules.push({ allow: key === "allow", path: m[2] });
    }
  }
  const own = groups.filter((g) => g.agents.includes(agent));
  const rules = (own.length ? own : groups.filter((g) => g.agents.includes("*"))).flatMap((g) => g.rules);
  let best = { allow: true, length: -1 };
  for (const r of rules) {
    const re = new RegExp(`^${r.path.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}`);
    if (re.test(path) && (r.path.length > best.length || (r.path.length === best.length && r.allow))) best = { allow: r.allow, length: r.path.length };
  }
  return best.allow;
}

// ---------------------------------------------------------------------------
// schema.org Event markup, which organisers add so that other sites can list their events
// ---------------------------------------------------------------------------
type Json = Record<string, unknown>;
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
const text = (v: unknown): string => (typeof v === "string" || typeof v === "number" ? plainText(String(v)) : "");

function findEvents(node: unknown, out: Json[], depth = 0): void {
  if (depth > 6 || !node || typeof node !== "object") return;
  if (Array.isArray(node)) return node.forEach((n) => findEvents(n, out, depth + 1));
  const o = node as Json;
  if (list(o["@type"]).some((t) => typeof t === "string" && /(Event|Festival)$/.test(t)) && o.startDate) out.push(o);
  else for (const v of Object.values(o)) findEvents(v, out, depth + 1);
}

/** A schema.org date: with no time it is an all-day date, with no offset it is UK time. */
export function schemaDate(v: unknown): { utc: string; allDay: boolean } | null {
  const m = typeof v === "string" ? v.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?)?$/) : null;
  if (!m) return null;
  const [, y, mo, d, h, mi, s, zone] = m;
  const date = h !== undefined && zone
    ? new Date(`${y}-${mo}-${d}T${h}:${mi}:${s ?? "00"}${zone === "Z" ? "Z" : `${zone.slice(0, 3)}:${zone.slice(-2)}`}`)
    : zonedToUtc(+y, +mo, +d, +(h ?? 0), +(mi ?? 0), +(s ?? 0));
  return Number.isNaN(date.getTime()) ? null : { utc: date.toISOString(), allDay: h === undefined };
}

export function schemaEvents(html: string, pageUrl: string, terms: PlaceTerm[], requireLocal: boolean, now = new Date()): PageResult {
  const found: Json[] = [];
  let broken = 0;
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      findEvents(JSON.parse(m[1]), found);
    } catch {
      broken++;
    }
  }
  const items = new Map<string, PageItem>();
  let skipped = broken;
  for (const e of found) {
    const start = schemaDate(e.startDate);
    const end = schemaDate(e.endDate);
    const title = text(e.name);
    if (!start || title.length < 3 || new Date((end ?? start).utc).getTime() < now.getTime() - 86400000) {
      skipped++;
      continue;
    }
    const place = (list(e.location).find((l) => l && typeof l === "object") ?? {}) as Json;
    const address = place.address && typeof place.address === "object"
      ? ["streetAddress", "addressLocality", "postalCode"].map((k) => text((place.address as Json)[k])).filter(Boolean).join(", ") : text(place.address);
    const venue = text(place.name) || (typeof e.location === "string" ? text(e.location) : "");
    const local = matchPlace(`${title} ${venue} ${address}`, terms);
    if (requireLocal && !local.matched) {
      skipped++;
      continue;
    }
    let link: string | null = null;
    try {
      link = safeLink(new URL(decodeEntities(typeof e.url === "string" ? e.url : pageUrl), pageUrl).href);
    } catch {
      link = pageUrl;
    }
    const prices = list(e.offers).map((o) => Number((o as Json)?.price ?? (o as Json)?.lowPrice)).filter((p) => Number.isFinite(p) && p >= 0);
    const low = prices.length ? Math.min(...prices) : null;
    const free = e.isAccessibleForFree === true || (low === 0 && Math.max(...prices) === 0);
    const ref = `${link}#${start.utc}`.slice(-300);
    items.set(ref, {
      ref, title: title.slice(0, 160), summary: null, link, published_at: null, community: local.community,
      starts_at: start.utc, ends_at: end && end.utc >= start.utc ? end.utc : null, all_day: start.allDay, recurrence: "none", recurrence_until: null,
      venue: venue || null, cancelled: /EventCancelled$/.test(String(e.eventStatus ?? "")),
      free, price: free || low === null || low === 0 ? null : `£${Number.isInteger(low) ? low : low.toFixed(2)}`,
    });
  }
  return { items: [...items.values()], skipped, complete: broken === 0 && found.length > 0 };
}

// ---------------------------------------------------------------------------
// Ucheldre Centre, Holyhead: every event is a card on one page, dated without a year
// ---------------------------------------------------------------------------
const months = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const weekdays = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/** "7:00 pm" as [19, 0]; null when there is no time. */
function clock(s: string): [number, number] | null {
  const m = s.match(/\b(\d{1,2})(?:[:.](\d{2}))?\s*([ap])m\b/i);
  return m ? [(+m[1] % 12) + (m[3].toLowerCase() === "p" ? 12 : 0), +(m[2] ?? 0)] : null;
}

/** The nearest year, from the given one, in which the date falls on that weekday. */
function yearFor(weekday: number, day: number, month: number, from: number): number | null {
  for (let y = from; y < from + 3; y++) {
    const d = new Date(Date.UTC(y, month, day));
    if (d.getUTCMonth() === month && d.getUTCDay() === weekday) return y;
  }
  return null;
}

const ucheldreTypes: Record<string, string> = {
  opera: "music", music: "music", broadcasts: "arts", theatre: "arts", film: "arts", dance: "arts", exhibitions: "arts", literary: "culture", children: "family",
};

export function ucheldreEvents(html: string, terms: PlaceTerm[], now = new Date()): PageResult {
  const items: PageItem[] = [];
  let skipped = 0;
  let unread = 0;
  const cards = html.split(/<div class="?event"?>/i).slice(1);
  for (const card of cards) {
    const link = safeLink(card.match(/href="(https:\/\/ucheldre\.org\/[^"]+)"/)?.[1]);
    const title = plainText(card.match(/class="etitle[^"]*">([\s\S]*?)<\/div>/)?.[1]);
    const when = plainText(card.match(/class="date[^"]*">([\s\S]*?)<\/div>/)?.[1]);
    const dates = [...when.matchAll(/([A-Za-z]+)\s+(\d{1,2})\s+([A-Za-z]+)([^-–]*)/g)]
      .map((m) => ({ weekday: weekdays.indexOf(m[1].toLowerCase()), day: +m[2], month: months.indexOf(m[3].toLowerCase()), time: clock(m[4]) }))
      .filter((d) => d.weekday >= 0 && d.month >= 0);
    if (!link || title.length < 3 || dates.length === 0) {
      skipped++;
      // Weekly classes are listed below the events with no dates, only a day and a time.
      if (!link?.includes("/recurringevent/")) unread++;
      continue;
    }
    const [first, last] = [dates[0], dates[dates.length - 1]];
    // The page has no years. The last date is still to come, so work back from it.
    const thisYear = now.getUTCFullYear();
    const at = (d: (typeof dates)[number], y: number) => zonedToUtc(y, d.month + 1, d.day, ...(d.time ?? [0, 0]));
    let endYear = yearFor(last.weekday, last.day, last.month, thisYear);
    if (endYear !== null && at(last, endYear).getTime() < now.getTime() - 86400000) endYear = yearFor(last.weekday, last.day, last.month, endYear + 1);
    const startYear = endYear === null ? null : dates.length === 1 ? endYear : endYear - (first.month > last.month ? 1 : 0);
    if (startYear === null || endYear === null || new Date(Date.UTC(startYear, first.month, first.day)).getUTCDay() !== first.weekday) {
      skipped++;
      unread++;
      continue;
    }
    const type = plainText(card.match(/class="type[A-Za-z][^"]*">([\s\S]*?)<\/div>/)?.[1]).toLowerCase();
    items.push({
      ref: link.slice(-300), title: title.slice(0, 160), summary: null, link, published_at: null, community: matchPlace("Holyhead", terms).community,
      starts_at: at(first, startYear).toISOString(), ends_at: dates.length > 1 ? at(last, endYear).toISOString() : null, all_day: first.time === null,
      recurrence: "none", recurrence_until: null, venue: "Canolfan Ucheldre Centre", cancelled: /\bcancelled\b/i.test(title),
      category: ucheldreTypes[type] ?? "community",
    });
  }
  return { items, skipped, complete: cards.length > 0 && unread === 0 };
}

// ---------------------------------------------------------------------------
// Cadw: one page lists events all over Wales; the event's own page has the dates
// ---------------------------------------------------------------------------
const cadwSites = new RegExp([
  "barclodiad y gawres", "beaumaris", "bodowyr", "bryn celli ddu", "bryngwyn", "caer gybi", "caer leb", "caer y twr", "din dryfol", "din ll[iu]gwy",
  "capel ll[iu]gwy", "ll[iu]gwy chambered", "hafoty", "holyhead", "llys rhosyr", "penmon", "penrhosfeilw", "presaddfed", "trefignath", "tregwehelydd",
  "ty mawr standing", "ty newydd chambered",
].join("|"));
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function cadwListing(html: string): { cards: number; local: { url: string; title: string; site: string }[] } {
  const cards = [...html.matchAll(/<a class="teaser__link" href="([^"]+)">([\s\S]*?)<\/a>/g)].map((m) => ({
    url: new URL(decodeEntities(m[1]), "https://cadw.gov.wales").href,
    title: plainText(m[2].match(/teaser__heading">([\s\S]*?)<\/span>/)?.[1]),
    site: plainText(m[2].match(/teaser__tag">([\s\S]*?)<\/div>/)?.[1]),
  }));
  return { cards: cards.length, local: cards.filter((c) => c.title.length >= 3 && cadwSites.test(fold(c.site)) && c.url.startsWith("https://cadw.gov.wales/")) };
}

/** Each run of days in a row is one entry, from the first day's opening time to the last day's close. */
export function cadwEvent(html: string, card: { url: string; title: string; site: string }, terms: PlaceTerm[], now = new Date()): PageItem[] {
  const days: { start: Date; end: Date | null; key: number }[] = [];
  for (const m of html.matchAll(/class="times__day">([\s\S]*?)<\/td>([\s\S]*?)<\/td>/g)) {
    const d = plainText(m[1]).match(/(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/);
    const month = d ? months.findIndex((n) => n.startsWith(d[2].toLowerCase())) : -1;
    if (!d || month < 0) continue;
    const times = [...plainText(m[2]).matchAll(/(\d{1,2}):(\d{2})/g)].map((t) => [+t[1], +t[2]]);
    if (times.length === 0) continue;
    const [open, close] = [times[0], times.length > 1 ? times[times.length - 1] : null];
    const at = (t: number[]) => zonedToUtc(+d[3], month + 1, +d[1], t[0], t[1]);
    days.push({ start: at(open), end: close ? at(close) : null, key: Date.UTC(+d[3], month, +d[1]) / 86400000 });
  }
  days.sort((a, b) => a.key - b.key);
  const runs: (typeof days)[] = [];
  for (const d of days) {
    const run = runs[runs.length - 1];
    if (run && d.key - run[run.length - 1].key <= 1) run.push(d);
    else runs.push([d]);
  }
  const adult = plainText(html.match(/class="price__category">\s*Adult\s*<\/td>([\s\S]*?)<\/td>/)?.[1]);
  return runs.filter((r) => (r[r.length - 1].end ?? r[r.length - 1].start) >= now).map((r) => {
    const end = r[r.length - 1].end ?? (r.length > 1 ? r[r.length - 1].start : null);
    return {
      // The last day stays put while earlier days pass, so the entry keeps its identity.
      ref: `${card.url}#${new Date(r[r.length - 1].key * 86400000).toISOString().slice(0, 10)}`.slice(-300),
      title: card.title.slice(0, 160), summary: null, link: card.url, published_at: null, community: matchPlace(card.site, terms).community,
      starts_at: r[0].start.toISOString(), ends_at: end && end > r[0].start ? end.toISOString() : null, all_day: false, recurrence: "none" as const, recurrence_until: null,
      venue: card.site, cancelled: /\bcancelled\b/i.test(card.title), price: /^£\d+(\.\d\d)?$/.test(adult) ? adult : null, free: /^free$/i.test(adult),
    };
  });
}

/** Reads a 'page' feed. A page that no longer looks as expected is an error, not an empty list. */
export async function readEventPage(source: { url: string; reader: string | null; require_local_match: boolean }, get: GetPage, terms: PlaceTerm[], now = new Date()): Promise<PageResult> {
  const html = await get(source.url);
  let result: PageResult;
  if (source.reader === "ucheldre") result = ucheldreEvents(html, terms, now);
  else if (source.reader === "cadw") {
    const { cards, local } = cadwListing(html);
    result = { items: [], skipped: cards - local.length, complete: cards > 0 };
    for (const card of local.slice(0, 30)) {
      try {
        const found = cadwEvent(await get(card.url), card, terms, now);
        result.items.push(...found);
        if (found.length === 0) result.complete = false;
      } catch {
        result.complete = false;
      }
    }
    if (local.length > 30) result.complete = false;
    if (cards === 0) throw new Error("No events found on the page. Its layout may have changed");
    return result;
  } else result = schemaEvents(html, source.url, terms, source.require_local_match, now);
  if (result.items.length === 0 && !result.complete) throw new Error("No events found on the page. Its layout may have changed");
  return result;
}
