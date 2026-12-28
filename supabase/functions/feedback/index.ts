// Supabase Edge Function: takes a message from the "Tell us what you think" page.
//
// Public (verify_jwt = false), because visitors needn't be members. Nothing is stored unless Cloudflare
// Turnstile confirms that a person sent it; without the secret the form is closed. The database limits
// how many can arrive.
// Deploy: merged to main (supabase/config.toml). Secrets: TURNSTILE_SECRET_KEY, ALLOWED_ORIGINS, IP_HASH_SALT.
import { createClient } from "npm:@supabase/supabase-js@2";
import { checkHuman, parseFeedback } from "../_shared/feedback.ts";
import { cors, env, json } from "../_shared/http.ts";
import { sha256Hex } from "../_shared/interest.ts";

Deno.serve(async (req) => {
  const headers = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return json(405, { status: "method_not_allowed" }, headers);
  const body = await req.json().catch(() => null);
  const secret = env("TURNSTILE_SECRET_KEY");
  // Admin → Feedback asks this, to say what is still missing.
  if (body?.action === "status") return json(200, { configured: secret !== "" }, headers);
  if (!secret) return json(503, { status: "unavailable" }, headers);

  const parsed = parseFeedback(body);
  if (!parsed.ok) return json(parsed.error === "check_failed" ? 403 : 400, { status: parsed.error }, headers);
  const { token, ...input } = parsed.value;
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  const human = await checkHuman({ secret, token, ip });
  if (human === "unavailable") {
    console.error("Turnstile gave no clear answer: check TURNSTILE_SECRET_KEY");
    return json(503, { status: "unavailable" }, headers);
  }
  if (human === "failed") return json(403, { status: "check_failed" }, headers);

  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  const { data, error } = await db.rpc("feedback_submit_internal", {
    p_kind: input.kind,
    p_message: input.message,
    p_name: input.name,
    p_email: input.email,
    p_locale: input.locale,
    p_ip_hash: ip ? await sha256Hex(`${env("IP_HASH_SALT")}:${ip}`) : null,
  });
  if (error) {
    console.error("feedback_submit_internal failed", error.message);
    return json(500, { status: "error" }, headers);
  }
  return json(data === "ok" ? 200 : 429, { status: data }, headers);
});
