// Pure helpers for the news and events bots: RSS/Atom and iCalendar → rows for
// community_updates and events. No Deno APIs, so the unit tests share this file.
//
// Copyright: feed items keep only a headline, a short excerpt and a link back to the
// publisher. Article text is never stored or republished.

export type FeedKind = "rss" | "ical" | "page";
export type FeedContent = "news" | "alerts" | "events";
export type Recurrence = "none" | "weekly" | "fortnightly" | "monthly_date" | "monthly_weekday";

export interface FeedSource {
  id: string;
  kind: FeedKind;
  url: string;
  content: FeedContent;
  /** How a web page is read; only for the kind "page". */
  reader?: string | null;
  excerpt_chars: number;
  require_local_match: boolean;
  etag: string | null;
  last_modified: string | null;
}

export interface PlaceTerm {
  term: string;
  community: string | null;
}

/** An item as sent to feeds_ingest. */
export interface IngestItem {
  ref: string;
  title: string;
  summary: string | null;
  link: string | null;
  published_at: string | null;
  community: string | null;
  // Events only
  starts_at?: string;
  ends_at?: string | null;
  all_day?: boolean;
  recurrence?: Recurrence;
  recurrence_until?: string | null;
  venue?: string | null;
  cancelled?: boolean;
}

export interface RawFeedItem {
  ref: string;
  title: string;
  link: string | null;
  summary: string;
  published: string | null;
}

export interface RawEvent {
  uid: string;
  summary: string;
  description: string;
  location: string;
  url: string | null;
  start: { utc: string; allDay: boolean } | null;
  end: { utc: string; allDay: boolean } | null;
  cancelled: boolean;
  rrule: string | null;
}

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------
const named: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’",
  ldquo: "“", rdquo: "”", hellip: "…", pound: "£", euro: "€", copy: "©", bull: "•",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    }
    return named[e.toLowerCase()] ?? m;
  });
}

const unCdata = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");

/** Plain text from feed markup: CDATA, entity-encoded HTML and tags all removed. */
export function plainText(s: string | null | undefined): string {
  if (!s) return "";
  let t = unCdata(s);
  // Feeds often entity-encode their HTML, so decode before and after removing tags.
  t = decodeEntities(t);
  t = t.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ").replace(/<br\s*\/?>|<\/p>/gi, " ").replace(/<[^>]+>/g, " ");
  t = decodeEntities(t);
  return t.replace(/\s+/g, " ").trim();
}

/** Shortens text to at most max characters at a word boundary. 0 keeps nothing. */
export function excerpt(text: string, max: number): string | null {
  if (max <= 0 || !text) return null;
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.4 ? cut.slice(0, space) : cut).replace(/[\s,;:.–-]+$/, "")}…`;
}

export function safeLink(v: string | null | undefined): string | null {
  const s = (v ?? "").trim();
  return /^https?:\/\/[^\s<>"]+$/i.test(s) && s.length <= 1000 ? s : null;
}

// ---------------------------------------------------------------------------
// RSS 2.0 and Atom
// ---------------------------------------------------------------------------
const tag = (block: string, name: string): string | null => {
  const m = block.match(new RegExp(`<(?:[\\w-]+:)?${name}\\b[^>]*?(?:/>|>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>)`, "i"));
  return m ? (m[1] ?? "") : null;
};
const attr = (el: string, name: string): string | null => {
  const m = el.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i"));
  return m ? decodeEntities(m[2] ?? m[3] ?? "") : null;
};

function toIso(v: string | null): string | null {
  if (!v) return null;
  const d = new Date(plainText(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function parseXmlFeed(xml: string): RawFeedItem[] {
  const isAtom = /<feed\b[^>]*xmlns=["']http:\/\/www\.w3\.org\/2005\/Atom/i.test(xml) && !/<item\b/i.test(xml);
  const blocks = xml.match(isAtom ? /<entry\b[\s\S]*?<\/entry>/gi : /<item\b[\s\S]*?<\/item>/gi) ?? [];
  const items: RawFeedItem[] = [];
  for (const b of blocks) {
    const title = plainText(tag(b, "title"));
    let link: string | null;
    if (isAtom) {
      const links = b.match(/<link\b[^>]*>/gi) ?? [];
      const alt = links.find((l) => !/rel=/i.test(l) || /rel=["']alternate["']/i.test(l)) ?? links[0];
      link = alt ? attr(alt, "href") : null;
    } else {
      link = plainText(tag(b, "link")) || null;
    }
    link = safeLink(link);
    const guid = plainText(tag(b, isAtom ? "id" : "guid"));
    const summary = plainText(tag(b, isAtom ? "summary" : "description") ?? (isAtom ? tag(b, "content") : null));
    const published = toIso(tag(b, isAtom ? "published" : "pubDate") ?? tag(b, isAtom ? "updated" : "date"));
    const ref = (guid || link || title).slice(0, 300);
    if (title && ref) items.push({ ref, title: title.slice(0, 200), link, summary, published });
  }
  return items;
}

// ---------------------------------------------------------------------------
// iCalendar (RFC 5545), enough for public event calendars
// ---------------------------------------------------------------------------
const TZ = "Europe/London";

function offsetMinutes(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(utcMs));
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((asUtc - utcMs) / 60000);
}

/** UTC instant for a wall-clock time in a time zone (default Europe/London). */
export function zonedToUtc(y: number, mo: number, d: number, h = 0, mi = 0, s = 0, timeZone = TZ): Date {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  let zone = timeZone;
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: zone });
  } catch {
    zone = TZ;
  }
  const first = guess - offsetMinutes(guess, zone) * 60000;
  return new Date(guess - offsetMinutes(first, zone) * 60000);
}

function parseIcalDate(value: string, params: Record<string, string>): { utc: string; allDay: boolean } | null {
  const m = value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  if (params.VALUE === "DATE" || h === undefined) return { utc: zonedToUtc(+y, +mo, +d).toISOString(), allDay: true };
  const date = z ? new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +(s ?? 0))) : zonedToUtc(+y, +mo, +d, +h, +mi, +(s ?? 0), params.TZID ?? TZ);
  return Number.isNaN(date.getTime()) ? null : { utc: date.toISOString(), allDay: false };
}

const icalText = (v: string) => v.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").replace(/\s+/g, " ").trim();

export function parseIcal(text: string): RawEvent[] {
  const lines = text.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "").split("\n");
  const events: RawEvent[] = [];
  let cur: Record<string, { value: string; params: Record<string, string> }> | null = null;
  for (const line of lines) {
    if (/^BEGIN:VEVENT$/i.test(line.trim())) {
      cur = {};
      continue;
    }
    if (/^END:VEVENT$/i.test(line.trim())) {
      if (cur) {
        const start = cur.DTSTART ? parseIcalDate(cur.DTSTART.value, cur.DTSTART.params) : null;
        const end = cur.DTEND ? parseIcalDate(cur.DTEND.value, cur.DTEND.params) : null;
        const uid = cur.UID?.value.trim() ?? "";
        const summary = icalText(cur.SUMMARY?.value ?? "");
        if (uid && summary && start) {
          events.push({
            uid: uid.slice(0, 300),
            summary: summary.slice(0, 160),
            description: plainText(icalText(cur.DESCRIPTION?.value ?? "")),
            location: icalText(cur.LOCATION?.value ?? "").slice(0, 300),
            url: safeLink(cur.URL?.value),
            start,
            end,
            cancelled: /^CANCELLED$/i.test(cur.STATUS?.value.trim() ?? ""),
            rrule: cur.RRULE?.value.trim() ?? null,
          });
        }
      }
      cur = null;
      continue;
    }
    if (!cur) continue;
    const colon = line.indexOf(":");
    if (colon < 1) continue;
    const [name, ...paramParts] = line.slice(0, colon).split(";");
    const params: Record<string, string> = {};
    for (const p of paramParts) {
      const [k, v] = p.split("=");
      if (k && v) params[k.toUpperCase()] = v.replace(/^"|"$/g, "");
    }
    const key = name.toUpperCase();
    if (!(key in cur)) cur[key] = { value: line.slice(colon + 1), params };
  }
  return events;
}

/** Maps the repeating patterns the site can show; anything else is kept as a one-off date. */
export function recurrenceFromRrule(rrule: string | null): { recurrence: Recurrence; until: string | null } {
  if (!rrule) return { recurrence: "none", until: null };
  const r = Object.fromEntries(rrule.split(";").map((p) => p.split("=").map((x) => x.toUpperCase())));
  const interval = Number(r.INTERVAL ?? 1);
  const untilMatch = (r.UNTIL ?? "").match(/^(\d{4})(\d{2})(\d{2})/);
  const until = untilMatch ? `${untilMatch[1]}-${untilMatch[2]}-${untilMatch[3]}` : null;
  if (r.COUNT || r.BYSETPOS || r.BYMONTH) return { recurrence: "none", until: null };
  if (r.FREQ === "WEEKLY" && (!r.BYDAY || !r.BYDAY.includes(","))) {
    if (interval === 1) return { recurrence: "weekly", until };
    if (interval === 2) return { recurrence: "fortnightly", until };
  }
  if (r.FREQ === "MONTHLY" && interval === 1) {
    if (!r.BYDAY && (!r.BYMONTHDAY || /^\d+$/.test(r.BYMONTHDAY))) return { recurrence: "monthly_date", until };
    if (r.BYDAY && /^[1-4](MO|TU|WE|TH|FR|SA|SU)$/.test(r.BYDAY)) return { recurrence: "monthly_weekday", until };
  }
  return { recurrence: "none", until: null };
}

// ---------------------------------------------------------------------------
// Relevance: does the item mention a place on Anglesey?
// ---------------------------------------------------------------------------
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Finds the first place term in the text. Longer terms win, so "Menai Bridge" beats
 * "Menai". Returns the community slug linked to the term, if any.
 */
export function matchPlace(text: string, terms: PlaceTerm[]): { matched: boolean; community: string | null } {
  const hay = fold(text);
  const sorted = [...terms].filter((t) => t.term.trim().length >= 3).sort((a, b) => b.term.length - a.term.length);
  let matched = false;
  for (const t of sorted) {
    const re = new RegExp(`(^|[^\\p{L}])${escapeRe(fold(t.term.trim()))}(?=[^\\p{L}]|$)`, "u");
    if (re.test(hay)) {
      if (t.community) return { matched: true, community: t.community };
      matched = true;
    }
  }
  return { matched, community: null };
}

// ---------------------------------------------------------------------------
// Feed → ingest items
// ---------------------------------------------------------------------------
export function newsItems(source: FeedSource, items: RawFeedItem[], terms: PlaceTerm[], max = 100): { items: IngestItem[]; skipped: number } {
  const out: IngestItem[] = [];
  let skipped = 0;
  for (const it of items.slice(0, max)) {
    const place = matchPlace(`${it.title} ${it.summary}`, terms);
    if (source.require_local_match && !place.matched) {
      skipped++;
      continue;
    }
    out.push({
      ref: it.ref,
      title: it.title,
      summary: excerpt(it.summary, source.excerpt_chars),
      link: it.link,
      published_at: it.published,
      community: place.community,
    });
  }
  return { items: out, skipped: skipped + Math.max(0, items.length - max) };
}

export function eventItems(source: FeedSource, events: RawEvent[], terms: PlaceTerm[], now = new Date(), max = 200): { items: IngestItem[]; skipped: number; complete: boolean } {
  const out: IngestItem[] = [];
  let skipped = 0;
  // Keep upcoming events and repeating ones that are still running.
  const live = events.filter((e) => {
    const { recurrence, until } = recurrenceFromRrule(e.rrule);
    const endMs = new Date((e.end ?? e.start)!.utc).getTime();
    if (endMs >= now.getTime() - 86400000) return true;
    return recurrence !== "none" && (!until || new Date(`${until}T23:59:59Z`).getTime() >= now.getTime());
  });
  skipped += events.length - live.length;
  live.sort((a, b) => a.start!.utc.localeCompare(b.start!.utc));
  for (const e of live.slice(0, max)) {
    const place = matchPlace(`${e.summary} ${e.location} ${e.description}`, terms);
    if (source.require_local_match && !place.matched) {
      skipped++;
      continue;
    }
    const { recurrence, until } = recurrenceFromRrule(e.rrule);
    let endsAt = e.end?.utc ?? null;
    // An all-day DTEND is exclusive: the event ends at the start of that day.
    if (e.start!.allDay && endsAt) endsAt = new Date(new Date(endsAt).getTime() - 60000).toISOString();
    if (endsAt && endsAt < e.start!.utc) endsAt = null;
    out.push({
      ref: e.uid,
      title: e.summary,
      summary: excerpt(e.description, source.excerpt_chars || 300),
      link: e.url,
      published_at: null,
      community: place.community,
      starts_at: e.start!.utc,
      ends_at: endsAt,
      all_day: e.start!.allDay,
      recurrence,
      recurrence_until: until,
      venue: e.location || null,
      cancelled: e.cancelled,
    });
  }
  return { items: out, skipped: skipped + Math.max(0, live.length - max), complete: events.length > 0 && live.length <= max };
}
