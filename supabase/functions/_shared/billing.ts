// Pure helpers for the billing Edge Functions, unit tested in tests/unit/billing.test.ts.

/** Production billing needs the owner's explicit approval, so live keys are refused outright. */
export function stripeKeyProblem(key: string | undefined): "missing" | "live_key_refused" | null {
  if (!key) return "missing";
  if (!key.startsWith("sk_test_") && !key.startsWith("rk_test_")) return "live_key_refused";
  return null;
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

/** Stripe coupon and promotion-code parameters for a Môn Connect discount code. */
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
