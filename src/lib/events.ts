import type { Dictionary, Locale } from "@/lib/i18n";
import { siteNames } from "@/lib/i18n/config";

export const eventCategories = [
  "music", "festival", "market", "sport", "charity", "community", "school", "culture", "family", "outdoors", "arts", "food", "other",
] as const;
export type EventCategory = (typeof eventCategories)[number];
export const recurrences = ["none", "weekly", "fortnightly", "monthly_date", "monthly_weekday"] as const;
export type Recurrence = (typeof recurrences)[number];
export type EventStatus = "scheduled" | "cancelled" | "postponed";
export type EventModeration = "draft" | "awaiting_approval" | "published" | "rejected" | "removed";
export type UpdateKind = "announcement" | "news" | "alert";

export interface CommunityBrief {
  slug: string;
  name_en: string;
  name_cy: string;
}

export interface Bilingual {
  title_en: string | null;
  title_cy: string | null;
  summary_en?: string | null;
  summary_cy?: string | null;
}

/** An organiser's poster, shown with their permission. */
export interface EventPoster {
  path: string;
  credit: string | null;
}

/** The copy of a poster made for lists, stored beside the full one. */
export const smallPoster = (path: string) => path.replace(/\.jpg$/, "-small.jpg");

export interface EventOccurrence extends Bilingual {
  id: string;
  category: EventCategory;
  occ_start: string;
  occ_end: string | null;
  all_day: boolean;
  recurrence: Recurrence;
  venue_name: string | null;
  community: CommunityBrief | null;
  status: EventStatus;
  is_free: boolean;
  price_text: string | null;
  featured: boolean;
  source_name: string | null;
  origin: "genuine" | "demo";
  poster?: EventPoster | null;
}

export interface UpdateItem extends Bilingual {
  id: string;
  kind: UpdateKind;
  body_en?: string | null;
  body_cy?: string | null;
  link_url: string | null;
  source_name: string | null;
  priority: number;
  published_at: string;
  ends_at: string | null;
  community?: CommunityBrief | null;
  origin: "genuine" | "demo";
}

/** A publisher's name. The team's own notices are saved under the site's name, which differs by language. */
export function sourceName(name: string | null, locale: Locale): string {
  if (!name) return "";
  return Object.values(siteNames).includes(name) ? siteNames[locale] : name;
}

/** The text in the reader's language, falling back to the other language when only one exists. */
export function pick(item: Bilingual, field: "title" | "summary", locale: Locale): string {
  const en = item[`${field}_en`] ?? null;
  const cy = item[`${field}_cy`] ?? null;
  return (locale === "cy" ? cy || en : en || cy) ?? "";
}

/** True when the text shown is in the other language, so the page can mark it with lang. */
export function pickLang(item: Bilingual, locale: Locale): Locale {
  if (locale === "cy") return item.title_cy ? "cy" : "en";
  return item.title_en ? "en" : "cy";
}

const tz = "Europe/London";
const intlLocale = (locale: Locale) => (locale === "cy" ? ["cy-GB", "en-GB"] : "en-GB");

export function formatEventWhen(start: string, end: string | null, allDay: boolean, locale: Locale): string {
  const s = new Date(start);
  const day = new Intl.DateTimeFormat(intlLocale(locale), { timeZone: tz, weekday: "short", day: "numeric", month: "short" });
  const time = new Intl.DateTimeFormat(intlLocale(locale), { timeZone: tz, hour: "2-digit", minute: "2-digit" });
  if (allDay) {
    if (end && localDay(end) !== localDay(start)) return `${day.format(s)} – ${day.format(new Date(end))}`;
    return day.format(s);
  }
  if (!end) return `${day.format(s)}, ${time.format(s)}`;
  const e = new Date(end);
  return localDay(end) === localDay(start)
    ? `${day.format(s)}, ${time.format(s)}–${time.format(e)}`
    : `${day.format(s)}, ${time.format(s)} – ${day.format(e)}, ${time.format(e)}`;
}

/** YYYY-MM-DD for the UK calendar day an instant falls on. */
export function localDay(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

export type RangeKey = "week" | "month" | "quarter";
export function rangeFor(key: RangeKey, now = new Date()): { from: string; to: string } {
  const days = key === "week" ? 7 : key === "month" ? 31 : 91;
  return { from: now.toISOString(), to: new Date(now.getTime() + days * 86400000).toISOString() };
}

/** Puts events already under way, such as a long exhibition, after the ones still to start. */
export function runningLast<T extends { occ_start: string }>(rows: T[], today: string): T[] {
  const running = (r: T) => localDay(r.occ_start) < today;
  return [...rows.filter((r) => !running(r)), ...rows.filter(running)];
}

/** Groups occurrences under their UK calendar day, in order. Events that began before today go at the end of today. */
export function groupByDay<T extends { occ_start: string }>(rows: T[], today = ""): [string, T[]][] {
  const map = new Map<string, T[]>();
  if (rows.some((r) => localDay(r.occ_start) <= today)) map.set(today, []);
  for (const r of runningLast(rows, today)) {
    const day = localDay(r.occ_start);
    const k = day < today ? today : day;
    map.set(k, [...(map.get(k) ?? []), r]);
  }
  return [...map.entries()];
}

export function formatDayHeading(day: string, locale: Locale): string {
  return new Intl.DateTimeFormat(intlLocale(locale), { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(new Date(`${day}T12:00:00Z`));
}

// ---------------------------------------------------------------------------
// datetime-local inputs are UK wall-clock time
// ---------------------------------------------------------------------------
function offsetMinutes(utcMs: number): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]),
  );
  return Math.round((Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - utcMs) / 60000);
}

/** "2027-07-15T19:30" (UK time) → ISO instant. Null when blank or not a date. */
export function ukLocalToIso(value: string): string | null {
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/);
  if (!m) return null;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0));
  const first = guess - offsetMinutes(guess) * 60000;
  return new Date(guess - offsetMinutes(first) * 60000).toISOString();
}

/** ISO instant → "2027-07-15T19:30" in UK time, for a datetime-local input. */
export function isoToUkLocal(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  const local = new Date(d.getTime() + offsetMinutes(d.getTime()) * 60000);
  return local.toISOString().slice(0, 16);
}

// ---------------------------------------------------------------------------
// Add to calendar
// ---------------------------------------------------------------------------
const icsEscape = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const icsUtc = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

export function buildIcs(e: { id: string; title: string; start: string; end: string | null; allDay: boolean; location?: string | null; url: string; description?: string | null }): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Hello Anglesey//What's On//EN", "BEGIN:VEVENT", `UID:${e.id}@monconnect`, `DTSTAMP:${icsUtc(new Date().toISOString())}`];
  if (e.allDay) {
    const d = localDay(e.start).replace(/-/g, "");
    const endDay = new Date(`${localDay(e.end ?? e.start)}T12:00:00Z`);
    endDay.setUTCDate(endDay.getUTCDate() + 1);
    lines.push(`DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${endDay.toISOString().slice(0, 10).replace(/-/g, "")}`);
  } else {
    lines.push(`DTSTART:${icsUtc(e.start)}`);
    if (e.end) lines.push(`DTEND:${icsUtc(e.end)}`);
  }
  lines.push(`SUMMARY:${icsEscape(e.title)}`);
  if (e.location) lines.push(`LOCATION:${icsEscape(e.location)}`);
  if (e.description) lines.push(`DESCRIPTION:${icsEscape(e.description)}`);
  lines.push(`URL:${e.url}`, "END:VEVENT", "END:VCALENDAR");
  return lines.join("\r\n");
}

export function eventHref(base: string, id: string): string {
  return `${base}?id=${encodeURIComponent(id)}`;
}

/** Hostname for "Read on …" when a feed item has no source name. */
export function hostOf(url: string | null): string {
  if (!url) return "";
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** OpenStreetMap search for a venue the organiser described in words. */
export function osmSearchLink(where: string): string {
  return `https://www.openstreetmap.org/search?query=${encodeURIComponent(`${where}, Anglesey`)}`;
}

// ---------------------------------------------------------------------------
// Member event form
// ---------------------------------------------------------------------------
export interface Draft {
  title_en: string;
  title_cy: string;
  summary_en: string;
  summary_cy: string;
  description: string;
  category: EventCategory;
  starts: string;
  ends: string;
  all_day: boolean;
  recurrence: Recurrence;
  recurrence_until: string;
  venue_name: string;
  address: string;
  community: string;
  organiser_name: string;
  organiser_url: string;
  ticket_url: string;
  is_free: boolean;
  price_text: string;
  accessibility_notes: string;
  status: EventStatus;
  status_note: string;
}

const httpsOk = (v: string) => !v.trim() || /^https:\/\/\S+$/i.test(v.trim());

/** Validation that mirrors the database checks, so members see problems before sending. */
export function draftProblems(d: Draft, f: Dictionary["news"]["form"]): string[] {
  const out: string[] = [];
  if (d.title_en.trim().length < 3 && d.title_cy.trim().length < 3) out.push(f.needTitle);
  const start = ukLocalToIso(d.starts);
  if (!start) out.push(f.needStart);
  const end = d.ends ? ukLocalToIso(d.ends) : null;
  if (start && end && end < start) out.push(f.endBeforeStart);
  if (![d.organiser_url, d.ticket_url].every(httpsOk)) out.push(f.badUrl);
  return out;
}

