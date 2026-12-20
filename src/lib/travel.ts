import type { CommunityBrief } from "@/lib/events";

export type StopMode = "bus" | "coach" | "rail" | "ferry" | "taxi";
export const stopModes: StopMode[] = ["bus", "rail", "ferry", "taxi"];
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
