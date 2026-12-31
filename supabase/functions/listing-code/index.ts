// Supabase Edge Function: emails a member the code they need to publish one listing.
//
// Only for members who approved themselves by email and haven't been authenticated by staff. The database decides
// whether a code is due and how many may go; the address comes from the member's account, never from the request.
// Deploy: merged to main (supabase/config.toml). Secrets: RESEND_API_KEY, EMAIL_FROM, ALLOWED_ORIGINS.
import { createClient } from "npm:@supabase/supabase-js@2";
import { cors, env, json } from "../_shared/http.ts";
import { listingCodeEmail, newCode } from "../_shared/listing-code.ts";

Deno.serve(async (req) => {
  const headers = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return json(405, { status: "method_not_allowed" }, headers);
  if (!env("RESEND_API_KEY") || !env("EMAIL_FROM")) return json(503, { status: "not_configured" }, headers);

  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  const { data: auth } = await db.auth.getUser(jwt);
  if (!auth.user) return json(401, { status: "sign_in_required" }, headers);
  const body = await req.json().catch(() => null);
  const listing = String(body?.listingId ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(listing)) return json(400, { status: "invalid_body" }, headers);

  const code = newCode();
  const { data, error } = await db.rpc("listing_code_issue", { p_user: auth.user.id, p_listing: listing, p_code: code });
  if (error) {
    console.error("listing_code_issue failed", error.message);
    return json(500, { status: "error" }, headers);
  }
  if (data.status !== "send") return json(200, { status: data.status }, headers);

  let problem: string | null = null;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env("RESEND_API_KEY")}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env("EMAIL_FROM"), to: [data.email], ...listingCodeEmail(code, data.title, data.locale) }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) problem = `Resend ${res.status}`;
  } catch (err) {
    problem = `Resend didn't answer: ${err instanceof Error ? err.message : "unknown"}`;
  }
  if (!problem) return json(200, { status: "sent" }, headers);
  console.error("listing code email failed", problem);
  await db.rpc("listing_code_failed", { p_id: data.id });
  return json(502, { status: "email_failed" }, headers);
});
