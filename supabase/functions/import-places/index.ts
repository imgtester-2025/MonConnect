// Supabase Edge Function: fills Eat & Drink, Places to Visit and Sport & Leisure from open data.
// Administrators only: it runs with the caller's own token, so the database checks
// administrator access with two-factor sign-in before anything is stored.
//   * Food Standards Agency: food businesses and hygiene ratings (Open Government Licence)
//   * DataMapWales: Cadw sites, bathing waters, coastal awards, nature reserves, country parks (OGL)
//   * OpenStreetMap via Overpass: cafés, pubs, attractions, beaches, sports venues, websites, opening hours (ODbL)
//   * Hello Anglesey's own short lists of sports venues, clubs, play centres and family attractions, each checked against a page
// Each source is imported on its own, so one failing source doesn't stop the others.
// Deploy: merged to main (supabase/config.toml). Secrets: ALLOWED_ORIGINS
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  chunk, datamapLayers, mergeBeachAwards, datamapUrl, fromDatamap, fromFsa, osmPlaces, overpassPlacesQuery,
  type DatamapLayer, type FsaEstablishment, type OsmElement, type PlaceRow, type PlaceSource, type WfsFeature,
} from "../_shared/places.ts";
import { familyRows } from "../_shared/children.ts";
import { listedRows } from "../_shared/sport.ts";
import { cors, env, json } from "../_shared/http.ts";

const userAgent = "MonConnect-places-import/1.0";
const getJson = async <T>(url: string, init: RequestInit = {}, attempt = 0): Promise<T> => {
  const res = await fetch(url, { ...init, headers: { Accept: "application/json", "User-Agent": userAgent, ...(init.headers ?? {}) } });
  if ((res.status === 429 || res.status === 503) && attempt < 3) {
    await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
    return getJson<T>(url, init, attempt + 1);
  }
  if (!res.ok) throw new Error(`${new URL(url).host} returned ${res.status}`);
  return (await res.json()) as T;
};
const notNull = <T>(v: T | null): v is T => v !== null;

async function fsaRows(): Promise<PlaceRow[]> {
  const FSA = "https://api.ratings.food.gov.uk";
  const headers = { "x-api-version": "2" };
  const list = (await getJson<{ authorities?: { LocalAuthorityId: number; Name: string }[] }>(`${FSA}/Authorities/basic`, { headers })).authorities ?? [];
  const anglesey = list.find((a) => /anglesey/i.test(a.Name));
  if (!anglesey) throw new Error("Anglesey not found in the Food Standards Agency list");
  const rows: PlaceRow[] = [];
  for (let page = 1; page <= 10; page++) {
    const data = await getJson<{ establishments?: FsaEstablishment[] }>(
      `${FSA}/Establishments?localAuthorityId=${anglesey.LocalAuthorityId}&pageSize=1000&pageNumber=${page}`, { headers });
    const batch = data.establishments ?? [];
    rows.push(...batch.map(fromFsa).filter(notNull));
    if (batch.length < 1000) break;
  }
  return rows;
}

async function datamapRows(): Promise<PlaceRow[]> {
  const rows: PlaceRow[] = [];
  for (const layer of Object.keys(datamapLayers) as DatamapLayer[]) {
    const data = await getJson<{ features?: WfsFeature[] }>(datamapUrl(layer));
    rows.push(...(data.features ?? []).map((f) => fromDatamap(layer, f)).filter(notNull));
  }
  return mergeBeachAwards(rows);
}

// Public Overpass servers with the same data. The main one refuses some cloud networks.
const overpassServers = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];

async function osmRows(): Promise<PlaceRow[]> {
  const failures: string[] = [];
  for (const url of overpassServers) {
    try {
      const data = await getJson<{ elements: OsmElement[]; remark?: string }>(url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ data: overpassPlacesQuery() }),
        signal: AbortSignal.timeout(40_000),
      });
      // A query that ran out of time answers 200 with a remark and part of the data.
      if (data.remark) throw new Error(data.remark);
      if (data.elements.length === 0) throw new Error("no places returned");
      return osmPlaces(data.elements);
    } catch (err) {
      failures.push(`${new URL(url).host}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  throw new Error(failures.join("; "));
}

// Official sources first, so OpenStreetMap details merge into places that already exist.
const sources: { source: PlaceSource; load: () => Promise<PlaceRow[]> }[] = [
  { source: "datamap_wales", load: datamapRows },
  { source: "fsa", load: fsaRows },
  { source: "mon_connect", load: async () => [...listedRows(), ...familyRows()] },
  { source: "openstreetmap", load: osmRows },
];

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
  const { error: denied } = await db.rpc("admin_places_summary");
  if (denied) return json(403, { error: "not_allowed" }, headers);

  let body: { sources?: PlaceSource[] } = {};
  try {
    body = await req.json();
  } catch {
    // An empty body imports from every source.
  }
  const wanted = new Set(body.sources?.length ? body.sources : sources.map((s) => s.source));
  const results: Record<string, unknown>[] = [];
  for (const { source, load } of sources.filter((s) => wanted.has(s.source))) {
    try {
      const rows = await load();
      if (rows.length === 0) throw new Error("The source returned nothing");
      const total = { source, found: rows.length, added: 0, updated: 0, merged: 0, skipped: 0, retired: 0 };
      const batches = chunk(rows, 400);
      for (const [i, batch] of batches.entries()) {
        const last = i === batches.length - 1;
        const { data, error } = await db.rpc("admin_import_places", {
          p_source: source, p_rows: batch, p_keep_refs: last ? rows.map((r) => r.source_ref) : null,
        });
        if (error) throw new Error(error.message);
        for (const k of ["added", "updated", "merged", "skipped", "retired"] as const) total[k] += (data as Record<string, number>)[k] ?? 0;
      }
      results.push(total);
    } catch (err) {
      results.push({ source, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return json(200, { results }, headers);
});
