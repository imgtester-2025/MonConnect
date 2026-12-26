// Supabase Edge Function: brings Anglesey jobs in from Adzuna for the jobs board.
//
// Two ways in, both checked by the database rather than here:
//   * Automatic runs: pg_cron calls this function with the x-jobs-secret header.
//   * "Fetch jobs now" in Admin → Jobs: runs with the administrator's own token.
// The database decides which jobs are on the island and removes those Adzuna no longer lists.
// Deploy: merged to main (supabase/config.toml, verify_jwt = false because pg_cron has no user token).
// Secrets: ADZUNA_APP_ID, ADZUNA_APP_KEY, ALLOWED_ORIGINS; ADZUNA_URL only to test against a stand-in.
import { createClient } from "npm:@supabase/supabase-js@2";
import { cors, env, json } from "../_shared/http.ts";
import { adzunaApi, adzunaUrl, type JobsPlan, type JobsResult, readAdzuna } from "../_shared/jobs.ts";

Deno.serve(async (req) => {
  const headers = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, headers);
  const secret = req.headers.get("x-jobs-secret");
  const authorization = req.headers.get("authorization") ?? "";
  if (!secret && !authorization.startsWith("Bearer ")) return json(401, { error: "sign_in_required" }, headers);
  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
    auth: { persistSession: false },
    global: { headers: secret ? {} : { Authorization: authorization } },
  });
  const { data, error } = await db.rpc("jobs_feed_plan", { p_secret: secret });
  if (error) return json(403, { error: error.message }, headers);
  const plan = data as JobsPlan;

  const [id, key] = [env("ADZUNA_APP_ID").trim(), env("ADZUNA_APP_KEY").trim()];
  const result: JobsResult | { status: "no_key" } = id && key
    ? await readAdzuna(plan, async (page) => {
      const res = await fetch(adzunaUrl(plan, page, id, key, env("ADZUNA_URL") || adzunaApi), {
        headers: { Accept: "application/json" }, signal: AbortSignal.timeout(20000),
      });
      return { status: res.status, body: res.ok ? await res.json().catch(() => null) : await res.body?.cancel() };
    })
    : { status: "no_key" };
  const saved = await db.rpc("jobs_feed_save", { p_secret: secret, p_result: { ...result, started_at: plan.started_at } });
  if (saved.error) return json(500, { error: saved.error.message }, headers);
  return json(200, { ...(saved.data as Record<string, unknown>), ...("error" in result ? { error: result.error } : {}) }, headers);
});
