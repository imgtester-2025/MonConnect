// Supabase Edge Function: lets the year's charity connect its own Stripe account, using the private
// link an administrator sends it. The link gives access to nothing but Stripe's own set-up form.
// Secrets: STRIPE_SECRET_KEY, SITE_URL, ALLOWED_ORIGINS
import Stripe from "npm:stripe@17";
import { createClient } from "npm:@supabase/supabase-js@2";
import { keyProblemError, stripeKeyProblem } from "../_shared/billing.ts";
import { accountReady, charityAccountParams, setupPageUrl, setupTokenPattern } from "../_shared/donations.ts";
import { cors, env, json } from "../_shared/http.ts";
import { sha256Hex } from "../_shared/interest.ts";

Deno.serve(async (req) => {
  const headers = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, headers);

  let body: { token?: unknown; action?: unknown; locale?: unknown };
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "invalid_body" }, headers);
  }
  const token = String(body?.token ?? "");
  if (!setupTokenPattern.test(token)) return json(404, { error: "link_not_found" }, headers);

  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  const { data: row, error } = await db.from("donation_accounts")
    .select("id, charity_year, registered_number, stripe_account_id, livemode, ready, charity:charity_years(name_en, name_cy, website)")
    .eq("setup_token_hash", await sha256Hex(token)).maybeSingle();
  if (error) return json(500, { error: "failed" }, headers);
  if (!row) return json(404, { error: "link_not_found" }, headers);
  const charity = row.charity as unknown as { name_en: string; name_cy: string; website: string | null };

  const { data: state } = await db.from("launch_state").select("environment").eq("id", 1).maybeSingle();
  const keyProblem = stripeKeyProblem(env("STRIPE_SECRET_KEY"), state?.environment);
  if (keyProblem) return json(503, { error: keyProblemError(keyProblem) }, headers);
  // Made while the site used the other kind of Stripe key: an administrator needs to send a new link.
  if (row.livemode !== (state?.environment === "live")) return json(404, { error: "link_not_found" }, headers);

  const stripe = new Stripe(env("STRIPE_SECRET_KEY"));
  try {
    let account = row.stripe_account_id as string | null;
    let ready = false;
    if (body.action === "link" && !account) {
      account = (await stripe.accounts.create(
        charityAccountParams({ ...charity, registered_number: row.registered_number }), { idempotencyKey: `donation-account-${row.id}` })).id;
      const { error: saveError } = await db.from("donation_accounts").update({ stripe_account_id: account }).eq("id", row.id);
      if (saveError) throw new Error(saveError.message);
    }
    if (account) {
      ready = accountReady(await stripe.accounts.retrieve(account));
      if (ready !== row.ready) await db.from("donation_accounts").update({ ready }).eq("id", row.id);
    }
    if (body.action === "link" && account && !ready) {
      const page = setupPageUrl(env("SITE_URL"), body.locale, token);
      const link = await stripe.accountLinks.create({ account, type: "account_onboarding", refresh_url: page, return_url: page });
      return json(200, { url: link.url }, headers);
    }
    return json(200, { year: row.charity_year, name_en: charity.name_en, name_cy: charity.name_cy, started: Boolean(account), ready }, headers);
  } catch (err) {
    console.error("donation set-up failed", String(err));
    return json(502, { error: "failed" }, headers);
  }
});
