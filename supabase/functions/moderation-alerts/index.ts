// Supabase Edge Function: emails the administrator about reported and held posts, and new feedback.
//
// Called by the database when there is something to send, and every five minutes for anything missed.
// Public (verify_jwt = false) and safe to call at any time: the request carries nothing to trust. The
// database decides what is waiting, who it goes to and how many emails an hour may go.
// Deploy: merged to main (supabase/config.toml). Secrets: RESEND_API_KEY, EMAIL_FROM, SITE_URL, ALLOWED_ORIGINS.
import { createClient } from "npm:@supabase/supabase-js@2";
import { alertEmail, type AlertBatch } from "../_shared/alerts.ts";
import { cors, env, json } from "../_shared/http.ts";

Deno.serve(async (req) => {
  const headers = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, headers);
  const configured = ["RESEND_API_KEY", "EMAIL_FROM", "SITE_URL"].every((name) => env(name) !== "");
  const body = (await req.json().catch(() => ({}))) as { action?: string } | null;
  // Admin → Settings → Email alerts asks this, to say what is still missing.
  if (body?.action === "status") return json(200, { configured }, headers);
  // Alerts stay in the database until there is a way to send them.
  if (!configured) return json(503, { error: "not_configured" }, headers);

  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  const { data, error } = await db.rpc("moderation_alerts_claim");
  if (error) {
    console.error("moderation_alerts_claim failed", error.message);
    return json(500, { error: "claim_failed" }, headers);
  }
  if (!data) return json(200, { sent: 0 }, headers);

  const batch = data as AlertBatch;
  let problem: string | null = null;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env("RESEND_API_KEY")}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env("EMAIL_FROM"), to: [batch.to], ...alertEmail(batch, env("SITE_URL")) }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      const reply = (await res.json().catch(() => null)) as { message?: string } | null;
      problem = `Resend ${res.status}: ${reply?.message ?? "no reason given"}`;
    }
  } catch (err) {
    problem = `Resend didn't answer: ${err instanceof Error ? err.message : "unknown"}`;
  }
  if (problem) console.error("alert email failed", problem);
  const saved = await db.rpc("moderation_alerts_result", { p_ids: batch.alerts.map((a) => a.id), p_error: problem });
  if (saved.error) console.error("moderation_alerts_result failed", saved.error.message);
  return problem ? json(502, { error: "email_failed" }, headers) : json(200, { sent: batch.alerts.length }, headers);
});
