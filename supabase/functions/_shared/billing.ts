// Pure helpers for the billing Edge Functions, unit tested in tests/unit/billing.test.ts.

/**
 * Which key may start a payment. A site that isn't live never takes real money, and a live site
 * never sells a plan or card for Stripe's test money. The database's launch_state decides which is which.
 */
export function stripeKeyProblem(key: string | undefined, environment: string | null | undefined): "missing" | "live_key_refused" | "test_key_refused" | null {
  const mode = stripeKeyMode(key);
  if (!mode) return "missing";
  if (mode === "live" && environment !== "live") return "live_key_refused";
  if (mode === "test" && environment === "live") return "test_key_refused";
  return null;
}

/** Restricted keys (rk_) and secret keys (sk_) both work; anything else counts as missing. */
export function stripeKeyMode(key: string | undefined): "live" | "test" | null {
  const m = /^(?:sk|rk)_(live|test)_/.exec(key ?? "");
  return m ? (m[1] as "live" | "test") : null;
}

/** What the browser is told: a wrong key on a live site is our problem to fix, not the customer's. */
export function keyProblemError(problem: "missing" | "live_key_refused" | "test_key_refused"): string {
  return problem === "live_key_refused" ? "live_key_refused" : "billing_unavailable";
}

/**
 * Whether a signed event may change anything. It must match the key's mode, and test events never
 * count on a live site. Live events are always kept, even if the site has been switched back,
 * because real customers have paid.
 */
export function eventRefusal(livemode: boolean, keyMode: "live" | "test", environment: string | null | undefined): string | null {
  if (livemode !== (keyMode === "live")) return "mode_mismatch";
  if (!livemode && environment === "live") return "test_event_refused";
  return null;
}

export interface PlanPrice {
  id: string;
  plan_code: string;
  billing_interval: "month" | "year";
  amount_pence: number;
  stripe_price_id: string | null;
  plan_name: string;
}

interface StripePriceLike {
  id: string;
  active: boolean;
  currency: string;
  unit_amount: number | null;
  recurring?: { interval: string } | null;
  product?: string | { id: string } | null;
}

/** The few Stripe calls ensureStripePrice and ensureCustomer need, so they can be tested without Stripe. */
export interface StripeProductsLike {
  products: {
    retrieve(id: string): Promise<{ id: string }>;
    create(params: { id: string; name: string; metadata: Record<string, string> }): Promise<{ id: string }>;
  };
}

export interface StripePricesLike extends StripeProductsLike {
  prices: { retrieve(id: string): Promise<StripePriceLike>; create(params: ReturnType<typeof planPriceParams>): Promise<{ id: string }> };
}

export function planPriceParams(price: PlanPrice) {
  return {
    currency: "gbp" as const,
    unit_amount: price.amount_pence,
    recurring: { interval: price.billing_interval },
    product: planProductId(price.plan_code),
    metadata: { plan_code: price.plan_code, plan_price_id: price.id },
  };
}

export const isMissing = (err: unknown) => (err as { code?: string } | null)?.code === "resource_missing";

/** One Stripe product per plan, with a fixed id, so discount codes can be limited to the right plans. */
export const planProductId = (planCode: string) => `hello-anglesey-${planCode}`;

export async function ensurePlanProduct(stripe: StripeProductsLike, planCode: string, planName: string): Promise<void> {
  const id = planProductId(planCode);
  try {
    await stripe.products.retrieve(id);
  } catch (err) {
    if (!isMissing(err)) throw err;
    try {
      await stripe.products.create({ id, name: `Hello Anglesey ${planName}`, metadata: { plan_code: planCode } });
    } catch (again) {
      // Someone else's checkout made it a moment ago.
      if ((again as { code?: string } | null)?.code !== "resource_already_exists") throw again;
    }
  }
}

/**
 * The Stripe price for a plan at the amount shown on the site. Creates one the first time a plan is
 * sold, after its price changes, when it hangs off another product, and when the stored one belongs to Stripe's other mode.
 * Existing subscribers stay on the price they signed up at.
 */
export async function ensureStripePrice(stripe: StripePricesLike, price: PlanPrice): Promise<{ id: string; created: boolean }> {
  if (price.stripe_price_id) {
    try {
      const found = await stripe.prices.retrieve(price.stripe_price_id);
      if (found.active && found.currency === "gbp" && found.unit_amount === price.amount_pence
          && found.recurring?.interval === price.billing_interval
          && (typeof found.product === "string" ? found.product : found.product?.id) === planProductId(price.plan_code)) return { id: found.id, created: false };
    } catch (err) {
      if (!isMissing(err)) throw err;
    }
  }
  await ensurePlanProduct(stripe, price.plan_code, price.plan_name);
  return { id: (await stripe.prices.create(planPriceParams(price))).id, created: true };
}

/**
 * When the first payment is due for a business that still has a free plan: the day the free plan ends.
 * Stripe Checkout needs at least 48 hours' notice and allows at most two years.
 */
export function trialEnd(freeUntil: string | null | undefined, now = Date.now()): number | null {
  const until = Date.parse(freeUntil ?? "");
  if (!Number.isFinite(until) || until <= now) return null;
  const hour = 3600_000;
  return Math.floor(Math.min(Math.max(until, now + 49 * hour), now + 729 * 24 * hour) / 1000);
}

/** False when the stored customer was deleted or belongs to Stripe's other mode. */
export async function customerExists(
  stripe: { customers: { retrieve(id: string): Promise<{ deleted?: boolean | void }> } }, id: string,
): Promise<boolean> {
  try {
    return !(await stripe.customers.retrieve(id)).deleted;
  } catch (err) {
    if (isMissing(err)) return false;
    throw err;
  }
}

/** What a business can do in Stripe's customer portal. Plan changes are made on the site, so prices always match. */
export function portalConfigurationParams(siteUrl: string) {
  const site = siteUrl.replace(/\/+$/, "");
  return {
    business_profile: { privacy_policy_url: `${site}/en/privacy/`, terms_of_service_url: `${site}/en/terms/` },
    features: {
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true },
      subscription_cancel: { enabled: true, mode: "at_period_end" as const },
    },
    metadata: { mon_connect: "portal" },
  };
}

export interface StripeSubscriptionLike {
  id: string;
  status: string;
  customer: string | { id: string };
  cancel_at_period_end?: boolean | null;
  current_period_end?: number | null;
  metadata?: Record<string, string> | null;
  items?: { data?: { current_period_end?: number | null; price?: { id?: string } | null }[] } | null;
}

/** Arguments for billing_apply_subscription from a Stripe subscription in an event. */
export function subscriptionArgs(sub: StripeSubscriptionLike, eventCreated: number) {
  const item = sub.items?.data?.[0];
  const periodEnd = sub.current_period_end ?? item?.current_period_end ?? null;
  const org = sub.metadata?.organisation_id ?? "";
  const price = item?.price?.id ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(org)) return { ok: false as const, error: "missing_organisation" };
  if (!price) return { ok: false as const, error: "missing_price" };
  return {
    ok: true as const,
    args: {
      p_event_created: new Date(eventCreated * 1000).toISOString(),
      p_subscription: sub.id,
      p_customer: typeof sub.customer === "string" ? sub.customer : sub.customer.id,
      p_org: org,
      p_price: price,
      p_status: sub.status,
      p_period_end: periodEnd ? new Date(periodEnd * 1000).toISOString() : null,
      p_cancel_at_period_end: Boolean(sub.cancel_at_period_end),
    },
  };
}

export function invoiceStatus(eventType: string, status: string | null | undefined): "paid" | "failed" | "open" | "void" | "uncollectible" {
  if (eventType === "invoice.payment_failed") return "failed";
  if (status === "paid" || status === "void" || status === "uncollectible") return status;
  return "open";
}

export function returnUrl(siteUrl: string, locale: string, orgId: string, outcome: "success" | "cancelled"): string {
  const l = locale === "cy" ? "cy" : "en";
  return `${siteUrl.replace(/\/+$/, "")}/${l}/account/business/?org=${encodeURIComponent(orgId)}&checkout=${outcome}`;
}

export interface PromoForCheckout {
  code: string;
  percent_off: number;
  duration: "once" | "repeating" | "forever";
  duration_months: number | null;
  max_redemptions: number | null;
  times_redeemed: number;
  expires_at: string | null;
  organisation_id: string | null;
}

/** Stripe coupon and promotion-code parameters for a Hello Anglesey discount code. */
export function promoStripeParams(promo: PromoForCheckout, customer: string | null) {
  const remaining = promo.max_redemptions === null ? undefined : Math.max(promo.max_redemptions - promo.times_redeemed, 1);
  return {
    coupon: {
      percent_off: promo.percent_off,
      duration: promo.duration,
      ...(promo.duration === "repeating" && promo.duration_months ? { duration_in_months: promo.duration_months } : {}),
      name: promo.code,
      metadata: { mon_connect_code: promo.code },
    },
    promotionCode: {
      code: promo.code,
      ...(remaining !== undefined ? { max_redemptions: remaining } : {}),
      ...(promo.expires_at ? { expires_at: Math.floor(new Date(promo.expires_at).getTime() / 1000) } : {}),
      // A code given to one business works only for that business's billing account.
      ...(promo.organisation_id && customer ? { customer } : {}),
      metadata: { mon_connect_code: promo.code },
    },
  };
}

/** Stripe promotion-code ids used in a completed Checkout session. */
export function promoRedemptions(session: { discounts?: { promotion_code?: string | { id: string } | null }[] | null }): string[] {
  return (session.discounts ?? [])
    .map((d) => (typeof d.promotion_code === "string" ? d.promotion_code : d.promotion_code?.id ?? null))
    .filter((id): id is string => Boolean(id));
}

/** Stripe coupon for the Puffin Card partner discount. The id is fixed per percentage and length, so it is created once. */
export function partnerCouponParams(percent: number, months: number) {
  return {
    id: `puffin-pass-partner-${percent}-${months}`,
    percent_off: percent,
    duration: "repeating" as const,
    duration_in_months: months,
    name: `Puffin Card partner ${percent}%`,
    metadata: { mon_connect_discount: "puffin_pass_partner" },
  };
}
