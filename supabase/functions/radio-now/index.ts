// Supabase Edge Function: what the community radio station is playing, and where to hear it.
// Public (verify_jwt = false). Reads the station's now-playing feed (AzuraCast) at the address an
// administrator saved in radio_station, so visitors' browsers don't contact it until they press play.
// Answers are kept for 15 seconds. If the station doesn't answer, it says so: nothing is made up.
// Deploy: merged to main (supabase/config.toml). Secrets: ALLOWED_ORIGINS.
import { createClient } from "npm:@supabase/supabase-js@2";
import { cors, env, json } from "../_shared/http.ts";
import { parseNowPlaying, silent, stationLinks, type RadioNow } from "../_shared/radio.ts";

const keepMs = 15_000;
let kept: { at: number; answer: Promise<RadioNow> } | null = null;

async function ask(): Promise<RadioNow> {
  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  try {
    const { data, error } = await db.from("radio_station").select("station_page, stream_url").eq("id", 1).single();
    if (error) throw new Error(error.message);
    const links = stationLinks(data.station_page);
    if (!links) return silent("unset");
    const res = await fetch(links.feed, {
      headers: { Accept: "application/json", "User-Agent": "MonConnect-radio/1.0" },
      redirect: "error",
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) throw new Error(`station returned ${res.status}`);
    return parseNowPlaying(await res.json(), data.stream_url);
  } catch (err) {
    console.error("radio-now", err instanceof Error ? err.message : err);
    return silent("unavailable");
  }
}

Deno.serve(async (req) => {
  const headers = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, headers);
  // One question at a time, shared by everyone who asks within a few seconds.
  if (!kept || Date.now() - kept.at > keepMs) kept = { at: Date.now(), answer: ask() };
  return json(200, await kept.answer, headers);
});
