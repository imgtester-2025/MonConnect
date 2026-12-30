import type { CommunityBrief } from "@/lib/events";
import type { Dictionary, Locale } from "@/lib/i18n";

/**
 * Transport for Wales' ticket search, on its home page. Its website terms (section 13)
 * allow links to the home page only, and no framing, so a station can't be filled in.
 */
export const trainBookingUrl: Record<Locale, string> = { en: "https://tfw.wales/", cy: "https://trc.cymru/" };

export type StopMode = "bus" | "coach" | "rail" | "ferry" | "taxi";
export const stopModes: StopMode[] = ["bus", "rail", "ferry", "taxi"];
/** Marks a stop on the live map. */
export const stopSymbol: Record<StopMode, string> = { bus: "🚌", coach: "🚌", rail: "🚆", ferry: "⛴️", taxi: "🚕" };
export type Bearing = "N" | "NE" | "E" | "SE" | "S" | "SW" | "W" | "NW";

export interface StopCard {
  id: string;
  atco_code: string;
  naptan_code: string | null;
  name: string;
  name_cy: string | null;
  indicator: string | null;
  street: string | null;
  landmark: string | null;
  bearing: Bearing | null;
  mode: StopMode;
  stop_type: string;
  community: CommunityBrief | null;
  lat: number;
  lon: number;
}
export interface StopDetail extends StopCard {
  checked_at: string;
  nearby: (StopCard & { distance_m: number })[];
}
export interface RailStation {
  crs: string;
  name_en: string;
  name_cy: string | null;
  on_island: boolean;
  sort: number;
}
export interface Departure {
  scheduled: string;
  expected: string;
  platform: string | null;
  destination: string;
  via: string | null;
  operator: string | null;
  cancelled: boolean;
  delayed: boolean;
  reason: string | null;
  calling_at: string[];
}
export interface Board {
  status: "live" | "unavailable";
  station: string | null;
  generated_at: string | null;
  messages: string[];
  departures: Departure[];
  source: string;
}
export type FeedStatus = "live" | "estimated" | "scheduled" | "unavailable";

/** A board is live only while it is fresh; an old board is still shown, marked out of date. */
export function boardState(b: Board | null, now: number, staleSeconds: number): "live" | "stale" | "unavailable" {
  if (!b || b.status !== "live" || !b.generated_at) return "unavailable";
  const age = (now - Date.parse(b.generated_at)) / 1000;
  return Number.isFinite(age) && age <= staleSeconds ? "live" : "stale";
}

export const stopName = (s: { name: string; name_cy: string | null }, locale: string) => (locale === "cy" && s.name_cy ? s.name_cy : s.name);

/** "Bulkeley Square (Stop B)" style label: the name with its indicator when it adds something. */
export function stopLabel(s: { name: string; name_cy: string | null; indicator: string | null }, locale: string): string {
  const name = stopName(s, locale);
  return s.indicator && !name.toLowerCase().includes(s.indicator.toLowerCase()) ? `${name} (${s.indicator})` : name;
}

/** The station's National Rail code from a NaPTAN rail stop, by matching names. */
export function stationFor(stop: { mode: StopMode; name: string }, stations: RailStation[]): RailStation | null {
  if (stop.mode !== "rail") return null;
  const key = (v: string) => v.toLowerCase().replace(/\brail station\b|\(.*?\)|[^a-z]/g, "");
  return stations.find((s) => key(s.name_en) === key(stop.name)) ?? null;
}

export interface LiveBus {
  vehicle: string;
  operator: string;
  line: string;
  direction: string | null;
  destination: string | null;
  lat: number;
  lon: number;
  bearing: number | null;
  recorded_at: string;
  age_seconds: number;
}
export interface BusFeed {
  status: "live" | "unavailable";
  generated_at: string | null;
  vehicles: LiveBus[];
  source: string;
}

/** How old a bus's own report is now, in seconds (the feed's age plus time since it was fetched). */
export function busAge(bus: LiveBus, feed: BusFeed, now: number): number {
  const since = feed.generated_at ? Math.max(0, (now - Date.parse(feed.generated_at)) / 1000) : 0;
  return Math.round(bus.age_seconds + since);
}

/**
 * Each bus is Live while its report is recent, then "last seen" until it is too old to show.
 * Buses past the limit are dropped here too, so a page left open never shows old positions.
 */
export function busesToShow(feed: BusFeed | null, now: number, liveSeconds: number, maxSeconds: number) {
  if (!feed || feed.status !== "live") return [];
  return feed.vehicles
    .map((b) => ({ bus: b, age: busAge(b, feed, now) }))
    .filter((v) => v.age <= maxSeconds)
    .map((v) => ({ ...v, live: v.age <= liveSeconds }));
}

/** "2 min ago" style ages, rounded down to whole minutes after the first minute. */
export function ageParts(seconds: number): { unit: "now" | "s" | "min"; n: number } {
  if (seconds < 15) return { unit: "now", n: 0 };
  if (seconds < 60) return { unit: "s", n: Math.round(seconds) };
  return { unit: "min", n: Math.floor(seconds / 60) };
}

/**
 * "17:31" on the island's clock, in either language. Times are written the same way in Welsh,
 * and browsers without Welsh date support would otherwise fall back to "05:31 PM".
 */
export const clockTime = (iso: string): string =>
  new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });

export interface TravelLink {
  id: string;
  category: keyof Dictionary["travel"]["links"]["categories"];
  title_en: string;
  title_cy: string | null;
  description_en: string | null;
  description_cy: string | null;
  url: string;
}
/** A link's wording in the visitor's language, falling back to English. */
export const linkText = (l: TravelLink, locale: Locale) => ({
  title: (locale === "cy" && l.title_cy) || l.title_en,
  description: (locale === "cy" && l.description_cy) || l.description_en,
});
/** Traffic Wales's own page of A55 cameras. Links to one camera add its id after "#". */
export const trafficCamerasUrl: Record<Locale, string> = {
  en: "https://traffic.wales/cctv-cameras/a55", cy: "https://traffig.cymru/camerau-traffig/a55",
};

/** One alert from Traffic Wales, in its own words. */
export interface RoadAlert {
  ref: string;
  text_en: string;
  text_cy: string | null;
  link_en: string | null;
  link_cy: string | null;
  updated_at: string | null;
}
/** What the bridge-status function sends: the Britannia Bridge, then the island's other trunk roads. */
export interface BridgeStatus {
  status: "live" | "unavailable";
  checked_at: string | null;
  alerts: RoadAlert[];
  roads?: RoadAlert[];
}
/** Traffic Wales's own list of alerts, and what it does on the bridge at each wind speed. */
export const bridgeAlertsUrl: Record<Locale, string> = {
  en: "https://traffic.wales/road-traffic-alerts", cy: "https://traffig.cymru/rhybuddion-traffig",
};
export const bridgeWindUrl: Record<Locale, string> = {
  en: "https://traffic.wales/high-winds-britannia-bridge", cy: "https://traffig.cymru/a55-pont-britannia-gwyntoedd-cryfion",
};
/** Traffic Wales's map, which adds what councils report for local roads. */
export const roadMapUrl: Record<Locale, string> = {
  en: "https://traffic.wales/road-traffic-map", cy: "https://traffig.cymru/map-traffig",
};
/** The speed limit in an alert's English wording, such as "Speed limit 30 mph"; null unless it is one a UK sign can show. */
export function speedLimit(text: string): number | null {
  const m = text.match(/speed (?:limit|restriction)(?: of)?\s*:?\s*(\d+)\s*mph|(\d+)\s*mph speed (?:limit|restriction)/i);
  const n = Number(m?.[1] ?? m?.[2]);
  return [10, 20, 30, 40, 50, 60, 70].includes(n) ? n : null;
}
