// Supabase Edge Function: starts a Stripe Checkout session for a business plan (spec §6.1).
// Test keys work only before launch and live keys only once the site is live (launch_state).
// Deploy: supabase functions deploy billing-checkout
// Secrets: STRIPE_SECRET_KEY (sk_test_… or sk_live_…), SITE_URL, ALLOWED_ORIGINS
import Stripe from "npm:stripe@17";
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  customerExists, ensureStripePrice, keyProblemError, partnerCouponParams, returnUrl, stripeKeyProblem, trialEnd,
} from "../_shared/billing.ts";
import { cors, env, json } from "../_shared/http.ts";
import { syncSitePromos } from "../_shared/promos-db.ts";

Deno.serve(async (req) => {
  const headers = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, headers);

  const admin = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  const { data: auth } = await admin.auth.getUser(jwt);
  if (!auth.user) return json(401, { error: "sign_in_required" }, headers);

  let body: { organisationId?: string; priceId?: string; locale?: string; promoCode?: string };
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "invalid_body" }, headers);
  }
  const org = String(body.organisationId ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(org) || !/^[0-9a-f-]{36}$/i.test(String(body.priceId ?? ""))) {
    return json(400, { error: "invalid_body" }, headers);
  }

  const { data: ctx } = await admin.rpc("billing_checkout_context", { p_org: org, p_user: auth.user.id });
  const keyProblem = stripeKeyProblem(env("STRIPE_SECRET_KEY"), ctx?.environment);
  if (keyProblem) return json(503, { error: keyProblemError(keyProblem) }, headers);
  if (!ctx?.billing_enabled) return json(503, { error: "billing_disabled" }, headers);
  if (!ctx.is_manager) return json(403, { error: "not_allowed" }, headers);

  const { data: price } = await admin.from("plan_prices")
    .select("id, plan_code, billing_interval, amount_pence, stripe_price_id, trial_days, active, plan:subscription_plans(name_en, active)")
    .eq("id", body.priceId).maybeSingle();
  const plan = price?.plan as unknown as { name_en: string; active: boolean } | null;
  if (!price?.active || !plan?.active || !(price.amount_pence > 0)) return json(400, { error: "price_unavailable" }, headers);

  const stripe = new Stripe(env("STRIPE_SECRET_KEY"));
  const stripePrice = await ensureStripePrice(stripe, { ...price, plan_name: plan.name_en });
  if (stripePrice.created) {
    const { error } = await admin.rpc("billing_set_plan_price", { p_plan_price: price.id, p_stripe_price: stripePrice.id });
    if (error) return json(500, { error: "generic" }, headers);
  }
  let customer = ctx.customer as string | null;
  if (customer && !(await customerExists(stripe, customer))) customer = null;
  if (!customer) {
    const created = await stripe.customers.create({ name: ctx.name, metadata: { organisation_id: org } });
    customer = created.id;
    await admin.rpc("billing_set_customer", { p_org: org, p_customer: customer });
  }

  // Codes this business could use are copied to Stripe first, so they also work on Stripe's own page.
  // If that fails, the payment still goes ahead without Stripe's code box, which would refuse every code.
  const promos = await syncSitePromos(stripe, admin, { id: org, customer }).catch((err) => {
    console.error("Discount codes not copied to Stripe:", err?.message ?? err);
    return null;
  });

  // An optional discount code is checked here and again by Stripe (expiry, limit, plan, customer).
  let promotionCode: string | null = null;
  const promoInput = String(body.promoCode ?? "").trim();
  if (promoInput) {
    if (!/^[A-Za-z0-9_-]{3,40}$/.test(promoInput)) return json(400, { error: "promo_invalid" }, headers);
    const { data: promo } = await admin.rpc("billing_promo_for_checkout", { p_org: org, p_code: promoInput, p_plan: price.plan_code });
    if (!promo?.ok) return json(400, { error: promo?.error ?? "promo_invalid" }, headers);
    promotionCode = promos?.ready.get(promo.code) ?? null;
    // Never charge full price to someone who entered a good code.
    if (!promotionCode) return json(502, { error: "promo_unavailable" }, headers);
  }

  // Businesses with a live Puffin Card offer get the partner discount, unless they entered a code.
  let partnerCoupon: string | null = null;
  if (!promotionCode) {
    const { data: partner } = await admin.rpc("pass_partner_discount", { p_org: org });
    if (partner?.eligible) {
      const params = partnerCouponParams(partner.percent, partner.months);
      try {
        partnerCoupon = (await stripe.coupons.retrieve(params.id)).id;
      } catch {
        partnerCoupon = (await stripe.coupons.create(params)).id;
      }
    }
  }

  // A business that still has a free plan (such as the founding offer) keeps its free time.
  const { data: freeUntil } = await admin.rpc("billing_free_until", { p_org: org, p_plan: price.plan_code });
  const firstPayment = trialEnd(freeUntil as string | null);

  // The redirect back proves nothing: entitlements change only when the signed webhook arrives.
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer,
    client_reference_id: org,
    line_items: [{ price: stripePrice.id, quantity: 1 }],
    ...(promotionCode ? { discounts: [{ promotion_code: promotionCode }] }
      : partnerCoupon ? { discounts: [{ coupon: partnerCoupon }] } : promos ? { allow_promotion_codes: true } : {}),
    subscription_data: {
      metadata: { organisation_id: org },
      ...(firstPayment ? { trial_end: firstPayment } : price.trial_days > 0 ? { trial_period_days: price.trial_days } : {}),
    },
    success_url: returnUrl(env("SITE_URL"), body.locale ?? "en", org, "success"),
    cancel_url: returnUrl(env("SITE_URL"), body.locale ?? "en", org, "cancelled"),
  });
  return json(200, { url: session.url }, headers);
});
