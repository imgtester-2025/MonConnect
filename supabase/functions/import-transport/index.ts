// Supabase Edge Function: fills the travel centre's stops and stations from NaPTAN, as
// published on DataMapWales (Open Government Licence). Administrators only: it runs with the
// caller's own token, so the database checks administrator access before anything is stored.
// Deploy: merged to main (supabase/config.toml). Secrets: ALLOWED_ORIGINS
import { createClient } from "npm:@supabase/supabase-js@2";
import { fromNaptan, naptanUrl, type NaptanFeature, type StopRow } from "../_shared/transport.ts";
import { chunk } from "../_shared/places.ts";
import { cors, env, json } from "../_shared/http.ts";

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
  const { error: denied } = await db.rpc("admin_travel_summary");
  if (denied) return json(403, { error: "not_allowed" }, headers);

  try {
    const res = await fetch(naptanUrl(), { headers: { Accept: "application/json", "User-Agent": "MonConnect-stops-import/1.0" } });
    if (!res.ok) throw new Error(`datamap.gov.wales returned ${res.status}`);
    const features = ((await res.json()) as { features?: NaptanFeature[] }).features ?? [];
    const rows = features.map(fromNaptan).filter((r): r is StopRow => r !== null);
    if (rows.length === 0) throw new Error("The source returned nothing");
    const total = { found: rows.length, added: 0, updated: 0, skipped: 0, retired: 0 };
    const batches = chunk(rows, 500);
    for (const [i, batch] of batches.entries()) {
      const last = i === batches.length - 1;
      const { data, error } = await db.rpc("admin_import_stops", { p_rows: batch, p_keep_codes: last ? rows.map((r) => r.atco_code) : null });
      if (error) throw new Error(error.message);
      for (const k of ["added", "updated", "skipped", "retired"] as const) total[k] += (data as Record<string, number>)[k] ?? 0;
    }
    return json(200, total, headers);
  } catch (err) {
    return json(200, { error: err instanceof Error ? err.message : String(err) }, headers);
  }
});
