// Supabase Edge Function: opens the Stripe customer portal so a business can change or
// cancel its plan and update card details. Works even if the site is switched back
// from live, so a paying customer can always cancel.
// Deploy: supabase functions deploy billing-portal
// Secrets: STRIPE_SECRET_KEY (sk_test_… or sk_live_…), SITE_URL, ALLOWED_ORIGINS
import Stripe from "npm:stripe@17";
import { createClient } from "npm:@supabase/supabase-js@2";
import { customerExists, portalConfigurationParams, returnUrl, stripeKeyMode } from "../_shared/billing.ts";
import { cors, env, json } from "../_shared/http.ts";

Deno.serve(async (req) => {
  const headers = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, headers);

  if (!stripeKeyMode(env("STRIPE_SECRET_KEY"))) return json(503, { error: "billing_unavailable" }, headers);

  const admin = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  const { data: auth } = await admin.auth.getUser(jwt);
  if (!auth.user) return json(401, { error: "sign_in_required" }, headers);

  const body = await req.json().catch(() => ({}));
  const org = String(body.organisationId ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(org)) return json(400, { error: "invalid_body" }, headers);
  const { data: ctx } = await admin.rpc("billing_checkout_context", { p_org: org, p_user: auth.user.id });
  if (!ctx?.is_manager) return json(403, { error: "not_allowed" }, headers);
  if (!ctx.customer) return json(404, { error: "no_billing_account" }, headers);

  const stripe = new Stripe(env("STRIPE_SECRET_KEY"));
  if (!(await customerExists(stripe, ctx.customer))) return json(404, { error: "no_billing_account" }, headers);
  // Our own portal settings, created on first use, so nothing needs saving in the Stripe dashboard.
  const configurations = await stripe.billingPortal.configurations.list({ active: true, limit: 100 });
  const configuration = configurations.data.find((c) => c.metadata?.mon_connect === "portal")
    ?? await stripe.billingPortal.configurations.create(portalConfigurationParams(env("SITE_URL")));
  const session = await stripe.billingPortal.sessions.create({
    customer: ctx.customer,
    configuration: configuration.id,
    return_url: returnUrl(env("SITE_URL"), body.locale ?? "en", org, "success").replace("&checkout=success", ""),
  });
  return json(200, { url: session.url }, headers);
});
