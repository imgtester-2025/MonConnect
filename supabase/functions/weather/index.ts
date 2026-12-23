// Supabase Edge Function: the weather forecast for one point, for the home page.
// Public (verify_jwt = false). Reads MET Norway's Locationforecast service (free, CC BY 4.0, no key).
// The visitor's browser never contacts MET Norway, and the point is rounded to about a kilometre.
// Answers are cached until the service says a new forecast is due. If it fails, the last forecast is
// returned with its own update time; the page shows only hours that forecast still covers.
// Deploy: merged to main (supabase/config.toml). Secrets: ALLOWED_ORIGINS; SITE_URL if set, or the
// first allowed origin, tells MET Norway which site is asking (their terms require it).
import { cors, env, json } from "../_shared/http.ts";
import { parseForecast, refreshAt, unavailableWeather, weatherAgent, weatherPoint, weatherUrl, type Weather } from "../_shared/weather.ts";

interface Entry {
  weather: Weather;
  refresh: number;
  modified: string | null;
}
const cache = new Map<string, Entry>();
const maxEntries = 500;
const failures = { count: 0, until: 0 };

function remember(key: string, entry: Entry) {
  cache.delete(key);
  cache.set(key, entry);
  if (cache.size > maxEntries) cache.delete(cache.keys().next().value!);
}

Deno.serve(async (req) => {
  const headers = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, headers);
  let point: ReturnType<typeof weatherPoint> = null;
  try {
    const body = (await req.json()) as { lat?: unknown; lon?: unknown };
    point = weatherPoint(body.lat, body.lon);
  } catch {
    // handled below
  }
  if (!point) return json(400, { error: "point_required" }, headers);

  const key = `${point.lat},${point.lon}`;
  const hit = cache.get(key);
  const now = Date.now();
  if (hit && now < hit.refresh) return json(200, hit.weather, headers);
  const agent = weatherAgent(env("SITE_URL"), env("ALLOWED_ORIGINS"));
  // Circuit breaker: after repeated failures, wait before asking again.
  if (!agent || now < failures.until) return json(200, hit?.weather ?? unavailableWeather(), headers);
  try {
    const res = await fetch(`${weatherUrl}?lat=${point.lat}&lon=${point.lon}`, {
      headers: { Accept: "application/json", "User-Agent": agent, ...(hit?.modified ? { "If-Modified-Since": hit.modified } : {}) },
      signal: AbortSignal.timeout(8000),
    });
    const refresh = refreshAt(res.headers.get("expires"), now);
    let entry: Entry;
    if (res.status === 304 && hit) {
      entry = { ...hit, refresh };
    } else {
      if (!res.ok) throw new Error(`weather service returned ${res.status}`);
      entry = { weather: parseForecast(await res.json()), refresh, modified: res.headers.get("last-modified") };
    }
    remember(key, entry);
    failures.count = 0;
    return json(200, entry.weather, headers);
  } catch (err) {
    failures.count += 1;
    if (failures.count >= 3) failures.until = now + 5 * 60_000;
    // The point is left out of the log: it may be where someone is.
    console.error("weather", err instanceof Error ? err.message : "error");
    return json(200, hit?.weather ?? unavailableWeather(), headers);
  }
});
