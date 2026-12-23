// Shared, dependency-free helpers for the weather Edge Function (unit-tested in tests/unit).

export interface WeatherHour {
  time: string;
  /** Degrees Celsius. */
  temp: number;
  /** Metres per second, and the direction the wind blows from in degrees. */
  wind: number | null;
  wind_from: number | null;
  /** MET Norway symbol code for the period that starts at this time, such as "lightrain" or "fair_day". */
  symbol: string | null;
  /** Millimetres in the hour that starts at this time; null where only longer periods are forecast. */
  rain: number | null;
}
export interface Weather {
  status: "live" | "unavailable";
  /** When MET Norway last updated the forecast. */
  updated_at: string | null;
  hours: WeatherHour[];
}

export const weatherUrl = "https://api.met.no/weatherapi/locationforecast/2.0/compact";
const hoursKept = 36;

export const unavailableWeather = (): Weather => ({ status: "unavailable", updated_at: null, hours: [] });

/**
 * Two decimals (about a kilometre) is as fine as the forecast needs, protects the visitor's exact
 * position and lets neighbours share a cached answer. Null outside the British Isles.
 */
export function weatherPoint(lat: unknown, lon: unknown): { lat: number; lon: number } | null {
  if (typeof lat !== "number" || typeof lon !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < 49 || lat > 61 || lon < -11 || lon > 2) return null;
  return { lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100 };
}

/** MET Norway refuses callers that don't say who they are: the site's own address does that. */
export function weatherAgent(siteUrl: string, allowedOrigins: string): string | null {
  const site = [siteUrl, ...allowedOrigins.split(",")].map((s) => s.trim()).find((s) => /^https:\/\/\S+$/.test(s));
  return site ? `MonConnect-weather/1.0 ${site}` : null;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** The next day and a half from a Locationforecast answer; throws when it isn't one. */
export function parseForecast(body: unknown): Weather {
  type Period = { summary?: { symbol_code?: string }; details?: Record<string, unknown> };
  type Step = { time?: string; data?: { instant?: { details?: Record<string, unknown> }; next_1_hours?: Period; next_6_hours?: Period } };
  const p = (body as { properties?: { meta?: { updated_at?: string }; timeseries?: Step[] } } | null)?.properties;
  const hours: WeatherHour[] = [];
  for (const step of (Array.isArray(p?.timeseries) ? p.timeseries : []).slice(0, hoursKept)) {
    const d = step.data?.instant?.details;
    const temp = num(d?.air_temperature);
    if (!step.time || !Number.isFinite(Date.parse(step.time)) || temp === null) continue;
    hours.push({
      time: step.time,
      temp,
      wind: num(d?.wind_speed),
      wind_from: num(d?.wind_from_direction),
      symbol: (step.data?.next_1_hours ?? step.data?.next_6_hours)?.summary?.symbol_code ?? null,
      rain: num(step.data?.next_1_hours?.details?.precipitation_amount),
    });
  }
  if (hours.length === 0) throw new Error("no forecast in the answer");
  return { status: "live", updated_at: p?.meta?.updated_at ?? null, hours };
}

/** When to ask again: the service's own Expires time, kept between 10 minutes and 2 hours. */
export function refreshAt(expires: string | null, now: number): number {
  const at = Date.parse(expires ?? "");
  return Math.min(Math.max(Number.isFinite(at) ? at : 0, now + 10 * 60_000), now + 2 * 3600_000);
}
