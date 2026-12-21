// Supabase Edge Function: starts a Stripe Checkout session for a business plan (spec §6.1).
// Test mode only: live keys are refused until the owner approves production billing.
// Deploy: supabase functions deploy billing-checkout
// Secrets: STRIPE_SECRET_KEY (sk_test_…), SITE_URL, ALLOWED_ORIGINS
import Stripe from "npm:stripe@17";
import { createClient } from "npm:@supabase/supabase-js@2";
import { partnerCouponParams, promoStripeParams, returnUrl, stripeKeyProblem, type PromoForCheckout } from "../_shared/billing.ts";
import { cors, env, json } from "../_shared/http.ts";

Deno.serve(async (req) => {
  const headers = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, headers);

  const keyProblem = stripeKeyProblem(env("STRIPE_SECRET_KEY"));
  if (keyProblem) return json(503, { error: keyProblem === "missing" ? "billing_unavailable" : "live_key_refused" }, headers);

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
  if (!ctx?.billing_enabled) return json(503, { error: "billing_disabled" }, headers);
  if (!ctx.is_manager) return json(403, { error: "not_allowed" }, headers);

  const { data: price } = await admin.from("plan_prices")
    .select("plan_code, stripe_price_id, trial_days, active").eq("id", body.priceId).maybeSingle();
  if (!price?.active || !price.stripe_price_id) return json(400, { error: "price_unavailable" }, headers);

  const stripe = new Stripe(env("STRIPE_SECRET_KEY"));
  let customer = ctx.customer as string | null;
  if (!customer) {
    const created = await stripe.customers.create({ name: ctx.name, metadata: { organisation_id: org } });
    customer = created.id;
    await admin.rpc("billing_set_customer", { p_org: org, p_customer: customer });
  }

  // An optional discount code is checked here and again by Stripe (expiry, limit, customer).
  let promotionCode: string | null = null;
  const promoInput = String(body.promoCode ?? "").trim();
  if (promoInput) {
    if (!/^[A-Za-z0-9_-]{3,40}$/.test(promoInput)) return json(400, { error: "promo_invalid" }, headers);
    const { data: promo } = await admin.rpc("billing_promo_for_checkout", { p_org: org, p_code: promoInput, p_plan: price.plan_code });
    if (!promo?.ok) return json(400, { error: promo?.error ?? "promo_invalid" }, headers);
    promotionCode = promo.stripe_promotion_code_id;
    if (!promotionCode) {
      const params = promoStripeParams(promo as PromoForCheckout, customer);
      const coupon = promo.stripe_coupon_id ?? (await stripe.coupons.create(params.coupon)).id;
      const created = await stripe.promotionCodes.create({ coupon, ...params.promotionCode });
      promotionCode = created.id;
      await admin.rpc("billing_set_promo_stripe", { p_code: promo.code, p_coupon: coupon, p_promotion: promotionCode });
    }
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

  // The redirect back proves nothing: entitlements change only when the signed webhook arrives.
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer,
    client_reference_id: org,
    line_items: [{ price: price.stripe_price_id, quantity: 1 }],
    ...(promotionCode ? { discounts: [{ promotion_code: promotionCode }] }
      : partnerCoupon ? { discounts: [{ coupon: partnerCoupon }] } : { allow_promotion_codes: true }),
    subscription_data: {
      metadata: { organisation_id: org },
      ...(price.trial_days > 0 ? { trial_period_days: price.trial_days } : {}),
    },
    success_url: returnUrl(env("SITE_URL"), body.locale ?? "en", org, "success"),
    cancel_url: returnUrl(env("SITE_URL"), body.locale ?? "en", org, "cancelled"),
  });
  return json(200, { url: session.url }, headers);
});
