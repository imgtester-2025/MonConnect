// Supabase Edge Function: live departure boards for the island's railway stations.
// Public (verify_jwt = false). Calls National Rail's Live Departure Board service through the
// Rail Data Marketplace with the key in the RAIL_DATA_KEY secret. Without a key, or when the
// service fails, the board says it is unavailable and gives a reason code: nothing is ever made up.
// Responses are cached for RAIL_CACHE_SECONDS (default 60) to stay well inside the quota.
// Deploy: merged to main (supabase/config.toml). Secrets: RAIL_DATA_KEY, ALLOWED_ORIGINS,
// optional RAIL_BOARD_URL (defaults to the Rail Data Marketplace departure board endpoint).
import { createClient } from "npm:@supabase/supabase-js@2";
import { boardFromLdb, cleanRailKey, railReasonFor, unavailableBoard, type Board, type RailUnavailableReason } from "../_shared/transport.ts";
import { cors, env, json } from "../_shared/http.ts";

const defaultUrl = "https://api1.raildata.org.uk/1010-live-departure-board-dep1_2/LDBWS/api/20220120/GetDepBoardWithDetails";
const cache = new Map<string, { at: number; board: Board }>();
const failures: { count: number; until: number; reason: RailUnavailableReason } = { count: 0, until: 0, reason: "source_unreachable" };

Deno.serve(async (req) => {
  const headers = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, headers);
  let crs = "";
  try {
    crs = String(((await req.json()) as { crs?: string }).crs ?? "").toUpperCase();
  } catch {
    // handled below
  }
  if (!/^[A-Z]{3}$/.test(crs)) return json(400, { error: "station_required" }, headers);
  // Only the stations an administrator has switched on.
  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), { auth: { persistSession: false } });
  const { data: station } = await db.from("rail_stations").select("crs").eq("crs", crs).maybeSingle();
  if (!station) return json(404, { error: "unknown_station" }, headers);

  const key = cleanRailKey(env("RAIL_DATA_KEY"));
  if (!key) return json(200, unavailableBoard("no_key"), headers);
  const ttl = (Number(env("RAIL_CACHE_SECONDS")) || 60) * 1000;
  const hit = cache.get(crs);
  if (hit && Date.now() - hit.at < ttl) return json(200, hit.board, headers);
  // Circuit breaker: after repeated failures, wait before asking again.
  if (Date.now() < failures.until) return json(200, hit?.board ?? unavailableBoard(failures.reason), headers);
  let status: number | null = null;
  try {
    const res = await fetch(`${env("RAIL_BOARD_URL") || defaultUrl}/${crs}?numRows=12`, {
      headers: { "x-apikey": key, Accept: "application/json", "User-Agent": "MonConnect-rail-board/1.0" },
      signal: AbortSignal.timeout(8000),
    });
    status = res.status;
    if (!res.ok) throw new Error(`rail service returned ${res.status}`);
    const board = boardFromLdb(await res.json());
    cache.set(crs, { at: Date.now(), board });
    failures.count = 0;
    return json(200, board, headers);
  } catch (err) {
    failures.count += 1;
    failures.reason = railReasonFor(status);
    if (failures.count >= 3) failures.until = Date.now() + 2 * 60_000;
    console.error("rail-board", crs, err instanceof Error ? err.message : err);
    // An older board is returned as it was, with its own time, so the page can mark it out of date.
    return json(200, hit?.board ?? unavailableBoard(failures.reason), headers);
  }
});
