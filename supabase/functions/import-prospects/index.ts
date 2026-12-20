// Supabase Edge Function: imports Anglesey businesses from open data into the admin prospect list.
// Administrators only: the import runs with the caller's own token, so the database checks
// administrator access with two-factor sign-in before anything is stored.
// Sources: OpenStreetMap via Overpass (ODbL, attribution required) and the Food Standards
// Agency ratings API (Open Government Licence).
// Deploy: merged to main (supabase/config.toml). Secrets: ALLOWED_ORIGINS
import { createClient } from "npm:@supabase/supabase-js@2";
import { chunk, fromFsa, fromOsm, mergeSources, overpassQuery, type FsaEstablishment, type OsmElement, type ProspectRow } from "../_shared/prospects.ts";
import { cors, env, json } from "../_shared/http.ts";

const OVERPASS = "https://overpass-api.de/api/interpreter";
const FSA = "https://api.ratings.food.gov.uk";
const userAgent = "MonConnect-prospect-import/1.0";

async function fetchOsm(): Promise<ProspectRow[]> {
  const res = await fetch(OVERPASS, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": userAgent },
    body: new URLSearchParams({ data: overpassQuery() }),
  });
  if (!res.ok) throw new Error(`OpenStreetMap returned ${res.status}`);
  const data = (await res.json()) as { elements?: OsmElement[] };
  return (data.elements ?? []).map(fromOsm).filter((r): r is ProspectRow => r !== null);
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
  return rows;
}

Deno.serve(async (req) => {
  const headers = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, headers);

  const authorization = req.headers.get("authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) return json(401, { error: "sign_in_required" }, headers);
  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
    auth: { persistSession: false },
    global: { headers: { Authorization: authorization } },
  });
  // Cheap early refusal; the import function checks again for every call.
  const { error: denied } = await db.rpc("admin_prospect_summary");
  if (denied) return json(403, { error: "not_allowed" }, headers);

  let body: { sources?: string[] } = {};
  try {
    body = await req.json();
  } catch {
    // An empty body imports from both sources.
  }
  const wanted = new Set(body.sources?.length ? body.sources : ["openstreetmap", "fsa"]);

  const problems: string[] = [];
  const [osm, fsa] = await Promise.all([
    wanted.has("openstreetmap") ? fetchOsm().catch((e) => (problems.push(String(e.message ?? e)), [])) : [],
    wanted.has("fsa") ? fetchFsa().catch((e) => (problems.push(String(e.message ?? e)), [])) : [],
  ]);
  const rows = mergeSources(osm, fsa);
  const totals = { found_openstreetmap: osm.length, found_fsa: fsa.length, added: 0, updated: 0, skipped: 0 };
  for (const part of chunk(rows, 1000)) {
    const { data, error } = await db.rpc("admin_import_prospects", { p_rows: part });
    if (error) return json(500, { error: "import_failed", detail: error.message, ...totals, problems }, headers);
    totals.added += data.added;
    totals.updated += data.updated;
    totals.skipped += data.skipped;
  }
  return json(problems.length && !rows.length ? 502 : 200, { ...totals, problems }, headers);
});
