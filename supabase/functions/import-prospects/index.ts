// Supabase Edge Function: imports Anglesey businesses from open data into the admin prospect list
// and queues new ones for the public directory. It publishes nothing: an administrator approves each one.
// Two ways in, both checked by the database rather than here:
//   * Automatic runs: pg_cron calls this function with the x-prospects-secret header.
//   * "Check for businesses now" in Admin → Prospects: runs with the administrator's own token.
// Sources: OpenStreetMap via Overpass (ODbL, attribution required) and the Food Standards
// Agency ratings API (Open Government Licence).
// Deploy: merged to main (supabase/config.toml, verify_jwt = false because pg_cron has no user token). Secrets: ALLOWED_ORIGINS
import { createClient } from "npm:@supabase/supabase-js@2";
import { chunk, fromFsa, fromOsm, overpassQuery, type FsaEstablishment, type OsmElement, type ProspectRow } from "../_shared/prospects.ts";
import { cors, env, json } from "../_shared/http.ts";

// Public Overpass servers with the same data. The main one refuses some cloud networks.
const overpassServers = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
const FSA = "https://api.ratings.food.gov.uk";
const userAgent = "MonConnect-prospect-import/1.0";

async function fetchOsm(): Promise<ProspectRow[]> {
  const failures: string[] = [];
  for (const url of overpassServers) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": userAgent },
        body: new URLSearchParams({ data: overpassQuery() }),
        signal: AbortSignal.timeout(40_000),
      });
      if (!res.ok) throw new Error(`answered ${res.status}`);
      const data = (await res.json()) as { elements?: OsmElement[]; remark?: string };
      // A query that ran out of time answers 200 with a remark and part of the data.
      if (data.remark) throw new Error(data.remark);
      if (!data.elements?.length) throw new Error("no businesses returned");
      return data.elements.map(fromOsm).filter((r): r is ProspectRow => r !== null);
    } catch (err) {
      failures.push(`${new URL(url).host}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  throw new Error(`OpenStreetMap: ${failures.join("; ")}`);
}

async function fetchFsa(): Promise<ProspectRow[]> {
  const headers = { "x-api-version": "2", Accept: "application/json", "User-Agent": userAgent };
  const auths = await fetch(`${FSA}/Authorities/basic`, { headers });
  if (!auths.ok) throw new Error(`Food Standards Agency returned ${auths.status}`);
  const list = ((await auths.json()) as { authorities?: { LocalAuthorityId: number; Name: string }[] }).authorities ?? [];
  const anglesey = list.find((a) => /anglesey/i.test(a.Name));
  if (!anglesey) throw new Error("Isle of Anglesey not found in the Food Standards Agency list");
  const rows: ProspectRow[] = [];
  for (let page = 1; page <= 10; page++) {
    const res = await fetch(`${FSA}/Establishments?localAuthorityId=${anglesey.LocalAuthorityId}&pageSize=1000&pageNumber=${page}`, { headers });
    if (!res.ok) throw new Error(`Food Standards Agency returned ${res.status}`);
    const data = (await res.json()) as { establishments?: FsaEstablishment[] };
    const batch = data.establishments ?? [];
    rows.push(...batch.map(fromFsa).filter((r): r is ProspectRow => r !== null));
    if (batch.length < 1000) break;
  }
  if (!rows.length) throw new Error("The Food Standards Agency returned no businesses");
  return rows;
}

Deno.serve(async (req) => {
  const headers = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, headers);

  const secret = req.headers.get("x-prospects-secret");
  const authorization = req.headers.get("authorization") ?? "";
  if (!secret && !authorization.startsWith("Bearer ")) return json(401, { error: "sign_in_required" }, headers);
  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
    auth: { persistSession: false },
    global: { headers: secret ? {} : { Authorization: authorization } },
  });
  // Refuses early; every later call is checked again.
  const { data: started, error: denied } = await db.rpc("prospects_feed_start", { p_secret: secret });
  if (denied) return json(403, { error: "not_allowed" }, headers);

  const problems: string[] = [];
  const complete: string[] = [];
  const read = async (source: string, load: () => Promise<ProspectRow[]>) => {
    try {
      const rows = await load();
      complete.push(source);
      return rows;
    } catch (err) {
      problems.push(err instanceof Error ? err.message : String(err));
      return [];
    }
  };
  const [osm, fsa] = await Promise.all([read("openstreetmap", fetchOsm), read("fsa", fetchFsa)]);
  const totals = { found_openstreetmap: osm.length, found_fsa: fsa.length, added: 0, updated: 0, skipped: 0 };
  // Small parts: a scheduled run has only a few seconds for each call. The database matches the two sources up.
  for (const part of chunk([...osm, ...fsa], 200)) {
    const { data, error } = await db.rpc("prospects_feed_save", { p_rows: part, p_secret: secret });
    if (error) return json(500, { error: "import_failed", detail: error.message, ...totals, problems }, headers);
    totals.added += data.added;
    totals.updated += data.updated;
    totals.skipped += data.skipped;
  }
  const done = await db.rpc("prospects_feed_done", { p_started: started, p_complete: complete, p_problems: problems.join("; "), p_secret: secret });
  if (done.error) return json(500, { error: "import_failed", detail: done.error.message, ...totals, problems }, headers);
  return json(complete.length ? 200 : 502, { ...totals, ready: done.data.ready, problems }, headers);
});
