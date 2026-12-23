"use client";

import { useSyncExternalStore } from "react";

export interface WeatherHour {
  time: string;
  temp: number;
  wind: number | null;
  wind_from: number | null;
  symbol: string | null;
  rain: number | null;
}
export interface Weather {
  status: "live" | "unavailable";
  updated_at: string | null;
  hours: WeatherHour[];
}

/** A town or village the visitor can pick. */
export interface WeatherPlace {
  slug: string;
  name_en: string;
  name_cy: string;
  lat: number;
  lon: number;
}
/** The visitor's choice: a named place, or their own position with the nearest place's name. */
export interface WeatherSpot {
  kind: "place" | "gps";
  /** The named place, or the nearest one to a GPS position; null when none is close. */
  slug: string | null;
  name_en: string | null;
  name_cy: string | null;
  lat: number;
  lon: number;
}

/** Shown until the visitor chooses: the county town, in the middle of the island. */
export const defaultSpot: WeatherSpot = { kind: "place", slug: "llangefni", name_en: "Llangefni", name_cy: "Llangefni", lat: 53.26, lon: -4.31 };

/** About a kilometre: enough for a forecast without keeping or sending an exact position. */
const round = (n: number) => Math.round(n * 100) / 100;
/** The area the weather function answers for (the British Isles). */
export const covered = (lat: number, lon: number) => lat >= 49 && lat <= 61 && lon >= -11 && lon <= 2;

export const placeSpot = (p: WeatherPlace): WeatherSpot => ({ kind: "place", slug: p.slug, name_en: p.name_en, name_cy: p.name_cy, lat: round(p.lat), lon: round(p.lon) });

function kmBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  return Math.hypot(x, (b.lat - a.lat) * rad) * 6371;
}

/** A GPS position, named after the nearest listed place within 5 km. */
export function gpsSpot(lat: number, lon: number, places: WeatherPlace[]): WeatherSpot {
  const [near] = places.map((p) => ({ p, km: kmBetween({ lat, lon }, p) })).filter((x) => x.km <= 5).sort((a, b) => a.km - b.km);
  return { kind: "gps", slug: near?.p.slug ?? null, name_en: near?.p.name_en ?? null, name_cy: near?.p.name_cy ?? null, lat: round(lat), lon: round(lon) };
}

/** Longitude and latitude from the hex form (EWKB) in which the database sends a geography point. */
export function pointFromHex(hex: string | null): { lat: number; lon: number } | null {
  if (!hex || !/^0101000020e6100000[0-9a-f]{32}$/i.test(hex)) return null;
  const view = new DataView(Uint8Array.from(hex.slice(18).match(/../g)!, (b) => parseInt(b, 16)).buffer);
  return { lon: view.getFloat64(0, true), lat: view.getFloat64(8, true) };
}

/** Reads a saved choice, ignoring anything that isn't one. */
export function parseSpot(raw: string | null): WeatherSpot | null {
  try {
    const v = JSON.parse(raw ?? "null") as Partial<WeatherSpot> | null;
    if (!v || (v.kind !== "place" && v.kind !== "gps") || typeof v.lat !== "number" || typeof v.lon !== "number" || !covered(v.lat, v.lon)) return null;
    const text = (s: unknown) => (typeof s === "string" && s ? s : null);
    const spot = { kind: v.kind, slug: text(v.slug), name_en: text(v.name_en), name_cy: text(v.name_cy), lat: round(v.lat), lon: round(v.lon) };
    return spot.kind === "place" && !(spot.slug && spot.name_en && spot.name_cy) ? null : spot;
  } catch {
    return null;
  }
}

/** The hour the clock is in, then the forecast three, six and nine hours on. Empty once the forecast has run out. */
export function hoursToShow(weather: Weather | null, now: number): { now: WeatherHour; later: WeatherHour[] } | null {
  if (!weather || weather.status !== "live") return null;
  const hour = Math.floor(now / 3600_000) * 3600_000;
  const at = (offset: number) => weather.hours.find((h) => Date.parse(h.time) === hour + offset * 3600_000);
  const current = at(0);
  return current ? { now: current, later: [3, 6, 9].map(at).filter((h): h is WeatherHour => Boolean(h)) } : null;
}

export type Sky =
  | "sunny" | "clear" | "mostlySunny" | "mostlyClear" | "partlyCloudy" | "cloudy" | "fog"
  | "lightRain" | "rain" | "heavyRain" | "showers" | "heavyShowers" | "sleet" | "snow" | "thunder";

/** MET Norway's symbol code in our own, shorter list of conditions. */
export function skyOf(symbol: string | null): Sky | null {
  if (!symbol) return null;
  const [code, time] = symbol.split("_");
  const night = time === "night";
  if (code.includes("thunder")) return "thunder";
  if (code.includes("sleet")) return "sleet";
  if (code.includes("snow")) return "snow";
  if (code.includes("rainshowers")) return code.startsWith("heavy") ? "heavyShowers" : "showers";
  if (code.includes("rain")) return code.startsWith("heavy") ? "heavyRain" : code.startsWith("light") ? "lightRain" : "rain";
  switch (code) {
    case "clearsky": return night ? "clear" : "sunny";
    case "fair": return night ? "mostlyClear" : "mostlySunny";
    case "partlycloudy": return "partlyCloudy";
    case "cloudy": return "cloudy";
    case "fog": return "fog";
    default: return null;
  }
}
export const isNight = (symbol: string | null) => Boolean(symbol?.endsWith("_night"));

/** Whole degrees, never "-0". */
export const degrees = (c: number) => `${Math.round(c) || 0}°`;
export const mph = (metresPerSecond: number) => Math.round(metresPerSecond * 2.23694);
export type Compass = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";
export const compass = (deg: number): Compass => (["n", "ne", "e", "se", "s", "sw", "w", "nw"] as const)[Math.round((((deg % 360) + 360) % 360) / 45) % 8];

// The choice stays on the visitor's own device until they change it.
const KEY = "mc-weather-place";
let cache: { raw: string | null; spot: WeatherSpot } = { raw: null, spot: defaultSpot };
let memory: string | null = null; // used when the browser blocks storage
const listeners = new Set<() => void>();

function snapshot(): WeatherSpot {
  let raw = memory;
  try {
    raw = window.localStorage.getItem(KEY) ?? memory;
  } catch {
    // Storage is blocked: the choice lasts until this page is closed.
  }
  if (raw !== cache.raw) cache = { raw, spot: parseSpot(raw) ?? defaultSpot };
  return cache.spot;
}
function subscribe(l: () => void) {
  listeners.add(l);
  window.addEventListener("storage", l);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", l);
  };
}
export function saveSpot(spot: WeatherSpot) {
  memory = JSON.stringify(spot);
  try {
    window.localStorage.setItem(KEY, memory);
  } catch {
    // As above.
  }
  listeners.forEach((l) => l());
}
/** The saved place; null while the page is still the pre-built one, so the default never flashes. */
export const useWeatherSpot = (): WeatherSpot | null => useSyncExternalStore<WeatherSpot | null>(subscribe, snapshot, () => null);
