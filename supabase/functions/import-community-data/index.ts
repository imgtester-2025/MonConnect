// Supabase Edge Function: refreshes community services from official and open data.
// Administrators only: it runs with the caller's own token, so the database checks
// administrator access with two-factor sign-in before anything is stored.
//   * GP surgeries: DataMapWales (Open Government Licence)
//   * Police neighbourhood teams: police.uk (Open Government Licence)
//   * Pharmacies, dentists, libraries, post offices, hospitals, defibrillators, bus routes: OpenStreetMap (ODbL)
// Each source is imported on its own, so one failing feed doesn't stop the others.
// Deploy: merged to main (supabase/config.toml). Secrets: ALLOWED_ORIGINS
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  ANGLESEY_POLICE_PREFIX, boundaryPolygon, datamapWfsUrl, dedupeBusRoutes, fromGp, fromOsmBusRoute, fromOsmDefibrillator, fromOsmService,
  fromPolice, overpassServicesQuery, type GpFeature, type OsmElement, type PoliceNeighbourhood, type PoliceOfficer,
  type ServiceKind, type ServiceRow,
} from "../_shared/community.ts";
import { cors, env, json } from "../_shared/http.ts";

const userAgent = "MonConnect-community-import/1.0";
const getJson = async <T>(url: string, init: RequestInit = {}, attempt = 0): Promise<T> => {
  const res = await fetch(url, { ...init, headers: { Accept: "application/json", "User-Agent": userAgent, ...(init.headers ?? {}) } });
  // police.uk and Overpass ask clients to slow down with 429; wait and try again a few times.
  if ((res.status === 429 || res.status === 503) && attempt < 4) {
    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
    return getJson<T>(url, init, attempt + 1);
  }
  if (!res.ok) throw new Error(`${new URL(url).host} returned ${res.status}`);
  return (await res.json()) as T;
};
const notNull = <T>(v: T | null): v is T => v !== null;

async function gpRows(): Promise<ServiceRow[]> {
  const [main, branch] = await Promise.all([
    getJson<{ features: GpFeature[] }>(datamapWfsUrl("gpmainsites_ogl")),
    getJson<{ features: GpFeature[] }>(datamapWfsUrl("gpbranchsites_ogl")),
  ]);
  return [...main.features.map((f) => fromGp(f, false)), ...branch.features.map((f) => fromGp(f, true))].filter(notNull);
}

async function policeRows(): Promise<ServiceRow[]> {
  const base = "https://data.police.uk/api/north-wales";
  const list = (await getJson<{ id: string }[]>(`${base}/neighbourhoods`)).filter((n) => n.id.startsWith(ANGLESEY_POLICE_PREFIX));
  const rows: ServiceRow[] = [];
  // police.uk rate-limits bursts, so neighbourhoods are fetched one at a time.
  for (const { id } of list) {
    const n = await getJson<PoliceNeighbourhood>(`${base}/${id}`);
    const boundary = await getJson<{ latitude: string; longitude: string }[]>(`${base}/${id}/boundary`).catch(() => []);
    const people = await getJson<PoliceOfficer[]>(`${base}/${id}/people`).catch(() => []);
    const row = fromPolice(n, boundaryPolygon(boundary), people);
    if (row) rows.push(row);
    await new Promise((r) => setTimeout(r, 250));
  }
  return rows;
}

// The main public server, then two mirrors, as in import-places.
const overpassServers = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];

async function osmElements(): Promise<OsmElement[]> {
  const errors: string[] = [];
  for (const url of overpassServers) {
    try {
      const data = await getJson<{ elements: OsmElement[] }>(url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ data: overpassServicesQuery() }),
        signal: AbortSignal.timeout(45_000),
      });
      if (data.elements.length) return data.elements;
      errors.push(`${new URL(url).host} returned nothing`);
    } catch (e) {
      errors.push(`${new URL(url).host}: ${String((e as Error).message ?? e)}`);
    }
  }
  throw new Error(errors.join("; "));
}

async function osmRows(): Promise<ServiceRow[]> {
  const elements = await osmElements();
  const services = [...elements.map(fromOsmService), ...elements.map(fromOsmDefibrillator)].filter(notNull);
  const buses = dedupeBusRoutes(elements.map(fromOsmBusRoute).filter(notNull));
  return [...services, ...buses];
}

const sources: { source: string; kinds: ServiceKind[]; load: () => Promise<ServiceRow[]> }[] = [
  { source: "datamap_wales", kinds: ["gp_surgery"], load: gpRows },
  { source: "police_uk", kinds: ["police_team"], load: policeRows },
  { source: "openstreetmap", kinds: ["pharmacy", "dentist", "library", "post_office", "hospital", "bus_route", "defibrillator"], load: osmRows },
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
  let wanted: string[] = [];
  try {
    wanted = ((await req.json()) as { sources?: string[] }).sources ?? [];
  } catch {
    // An empty body refreshes every source.
  }

  const results: Record<string, unknown> = {};
  for (const s of sources.filter((x) => !wanted.length || wanted.includes(x.source))) {
    try {
      const rows = await s.load();
      if (!rows.length) throw new Error("no rows returned");
      let totals = { added: 0, updated: 0, skipped: 0, retired: 0 };
      for (let i = 0; i < rows.length; i += 500) {
        const part = rows.slice(i, i + 500);
        const { data, error } = await db.rpc("admin_import_community_services", {
          p_source: s.source, p_kinds: s.kinds, p_rows: part,
          p_keep_refs: i + 500 >= rows.length ? rows.map((r) => r.source_ref) : null,
        });
        if (error) throw new Error(error.message);
        totals = { added: totals.added + data.added, updated: totals.updated + data.updated, skipped: totals.skipped + data.skipped, retired: totals.retired + data.retired };
      }
      results[s.source] = { ok: true, ...totals };
    } catch (e) {
      results[s.source] = { ok: false, error: String((e as Error).message ?? e) };
    }
  }
  return json(200, results, headers);
});
