// Supabase Edge Function: genuine interest registration (spec §11.2).
// Deploy: supabase functions deploy interest --no-verify-jwt
// Secrets: SITE_URL, ALLOWED_ORIGINS (comma-separated), RESEND_API_KEY, EMAIL_FROM, IP_HASH_SALT
// (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the platform.)
import { createClient } from "npm:@supabase/supabase-js@2";
import { interestLinks, parseInterest, randomToken, sha256Hex, verificationEmail } from "../_shared/interest.ts";

const env = (name: string) => Deno.env.get(name) ?? "";

function cors(origin: string | null): Record<string, string> {
  const allowed = env("ALLOWED_ORIGINS").split(",").map((o) => o.trim()).filter(Boolean);
  const allow = origin && allowed.includes(origin) ? origin : allowed[0] ?? "";
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    Vary: "Origin",
  };
}

function json(status: number, body: unknown, headers: Record<string, string>) {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, "Content-Type": "application/json" } });
}

Deno.serve(async (req) => {
  const headers = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return json(405, { status: "method_not_allowed" }, headers);

  // Never accept a sign-up we can't verify: without an email provider, store nothing.
  if (!env("RESEND_API_KEY") || !env("EMAIL_FROM") || !env("SITE_URL")) {
    return json(503, { status: "email_unavailable" }, headers);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json(400, { status: "invalid_body" }, headers);
  }
  const parsed = parseInterest(body);
  if (!parsed.ok) return json(400, { status: parsed.error }, headers);
  const input = parsed.value;

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  const ipHash = ip ? await sha256Hex(`${env("IP_HASH_SALT")}:${ip}`) : null;
  const verifyToken = randomToken();
  const unsubscribeToken = randomToken();

  const supabase = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  const { data: outcome, error } = await supabase.rpc("register_interest_internal", {
    p_email: input.email,
    p_locality_slug: input.locality,
    p_topics: input.topics,
    p_interest_type: input.interestType,
    p_locale: input.locale,
    p_wants_early_access: input.wantsEarlyAccess,
    p_marketing_consent: input.marketingConsent,
    p_consent_version: input.consentVersion,
    p_ip_hash: ipHash,
    p_verification_token_hash: await sha256Hex(verifyToken),
    p_unsubscribe_token_hash: await sha256Hex(unsubscribeToken),
  });
  if (error) {
    console.error("register_interest_internal failed", error.message);
    return json(500, { status: "error" }, headers);
  }
  if (outcome === "rate_limited") return json(429, { status: "rate_limited" }, headers);

  if (outcome === "send_verification") {
    const mail = verificationEmail(input.locale, interestLinks(env("SITE_URL"), input.locale, verifyToken, unsubscribeToken));
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env("RESEND_API_KEY")}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env("EMAIL_FROM"), to: [input.email], subject: mail.subject, text: mail.text, html: mail.html }),
    });
    if (!res.ok) {
      console.error("Resend failed", res.status, await res.text());
      return json(502, { status: "email_failed" }, headers);
    }
  }

  // Same answer whether the address was new or already confirmed, so the form
  // can't be used to find out who has registered.
  return json(200, { status: "ok" }, headers);
});
