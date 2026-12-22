// Supabase Edge Function: live bus positions on and around the island.
// Public (verify_jwt = false). Reads the Bus Open Data Service SIRI-VM datafeed with the key in
// the BODS_API_KEY secret. Only positions reported within travel.bus_max_age_seconds are
// returned, each with its own report time; nothing is estimated or moved. Without a key, or
// when the service fails, the answer says live positions are unavailable and gives a reason code.
// Responses are cached for BUS_CACHE_SECONDS (default 20) so every visitor shares one request.
// Deploy: merged to main (supabase/config.toml). Secrets: BODS_API_KEY, ALLOWED_ORIGINS,
// optional BODS_URL (defaults to the BODS datafeed endpoint).
import { createClient } from "npm:@supabase/supabase-js@2";
import { busFeedUrl, busSource, cleanKey, liveBuses, parseSiriVm, reasonFor, unavailableBuses, type BusFeed, type UnavailableReason } from "../_shared/buses.ts";
import { cors, env, json } from "../_shared/http.ts";

const defaultUrl = "https://data.bus-data.dft.gov.uk/api/v1/datafeed/";
let cache: { at: number; feed: BusFeed } | null = null;
const failures: { count: number; until: number; reason: UnavailableReason } = { count: 0, until: 0, reason: "source_unreachable" };

async function maxAge(): Promise<number> {
  try {
    const db = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), { auth: { persistSession: false } });
    const { data } = await db.from("site_settings").select("value").eq("key", "travel.bus_max_age_seconds").maybeSingle();
    const n = Number(data?.value);
    return Number.isFinite(n) && n >= 30 ? Math.min(n, 3600) : 300;
  } catch {
    return 300;
  }
}

Deno.serve(async (req) => {
  const headers = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, headers);

  const key = cleanKey(env("BODS_API_KEY"));
  if (!key) return json(200, unavailableBuses("no_key"), headers);
  const ttl = (Number(env("BUS_CACHE_SECONDS")) || 20) * 1000;
  if (cache && Date.now() - cache.at < ttl) return json(200, cache.feed, headers);
  // An earlier answer is refiltered so buses that have gone quiet since then drop off.
  const fromCache = async () => {
    if (!cache) return unavailableBuses(failures.reason);
    return { ...cache.feed, vehicles: liveBuses(cache.feed.vehicles, Date.now(), await maxAge()) };
  };
  if (Date.now() < failures.until) return json(200, await fromCache(), headers);
  let status: number | null = null;
  try {
    const res = await fetch(busFeedUrl(env("BODS_URL") || defaultUrl, key), {
      // The service answers 406 to "application/xml": it only offers text/xml.
      headers: { Accept: "text/xml, */*;q=0.8", "User-Agent": "MonConnect-bus-positions/1.0" },
      signal: AbortSignal.timeout(10_000),
    });
    status = res.status;
    if (!res.ok) throw new Error(`bus service returned ${res.status}`);
    const now = Date.now();
    const feed: BusFeed = {
      status: "live",
      generated_at: new Date(now).toISOString(),
      vehicles: liveBuses(parseSiriVm(await res.text()), now, await maxAge()),
      source: busSource,
    };
    cache = { at: now, feed };
    failures.count = 0;
    return json(200, feed, headers);
  } catch (err) {
    failures.count += 1;
    failures.reason = reasonFor(status);
    if (failures.count >= 3) failures.until = Date.now() + 2 * 60_000;
    // Never log the request URL: it carries the key.
    console.error("bus-positions", err instanceof Error ? err.message.replace(/api_key=[^&\s]+/g, "api_key=…") : "error");
    return json(200, await fromCache(), headers);
  }
});
