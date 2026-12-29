import { describe, expect, it } from "vitest";
import { trialEnd,
  customerExists, ensureStripePrice, eventRefusal, keyProblemError, planPriceParams, portalConfigurationParams, stripeKeyMode,
} from "../../supabase/functions/_shared/billing";
import { invoiceStatus, promoRedemptions, promoStripeParams, returnUrl, stripeKeyProblem, subscriptionArgs } from "../../supabase/functions/_shared/billing";

const org = "0b6f8c3e-1d2a-4b5c-9e8f-123456789abc";

describe("stripeKeyProblem", () => {
  it("takes real money only on a live site, and only real money there", () => {
    expect(stripeKeyProblem(undefined, "live")).toBe("missing");
    expect(stripeKeyProblem("pk_live_abc", "live")).toBe("missing");
    for (const kind of ["sk", "rk"]) {
      expect(stripeKeyProblem(`${kind}_live_abc`, "demo")).toBe("live_key_refused");
      expect(stripeKeyProblem(`${kind}_live_abc`, null)).toBe("live_key_refused");
      expect(stripeKeyProblem(`${kind}_live_abc`, "live")).toBeNull();
      expect(stripeKeyProblem(`${kind}_test_abc`, "live")).toBe("test_key_refused");
      expect(stripeKeyProblem(`${kind}_test_abc`, "demo")).toBeNull();
    }
    expect(stripeKeyMode("sk_live_x")).toBe("live");
    expect(keyProblemError("test_key_refused")).toBe("billing_unavailable");
  });
  it("keeps live events and refuses test events on a live site", () => {
    expect(eventRefusal(true, "live", "live")).toBeNull();
    expect(eventRefusal(true, "live", "demo")).toBeNull();
    expect(eventRefusal(false, "test", "demo")).toBeNull();
    expect(eventRefusal(false, "test", "live")).toBe("test_event_refused");
    expect(eventRefusal(true, "test", "demo")).toBe("mode_mismatch");
    expect(eventRefusal(false, "live", "live")).toBe("mode_mismatch");
  });
});

describe("ensureStripePrice", () => {
  const price = { id: "pp1", plan_code: "premium", billing_interval: "month" as const, amount_pence: 999, stripe_price_id: "price_old", plan_name: "Premium" };
  const good = { id: "price_old", active: true, currency: "gbp", unit_amount: 999, recurring: { interval: "month" }, product: "hello-anglesey-premium" };
  const fake = (retrieve: () => Promise<typeof good>) => ({
    prices: { retrieve, create: async () => ({ id: "price_new" }) },
    products: { retrieve: async (id: string) => ({ id }), create: async (p: { id: string }) => p },
  });
  it("reuses a matching price", async () => {
    expect(await ensureStripePrice(fake(async () => good), price)).toEqual({ id: "price_old", created: false });
  });
  it("makes a new one when there is none, the amount changed, or it belongs to the other mode", async () => {
    const created = { id: "price_new", created: true };
    expect(await ensureStripePrice(fake(async () => good), { ...price, stripe_price_id: null })).toEqual(created);
    expect(await ensureStripePrice(fake(async () => good), { ...price, amount_pence: 1200 })).toEqual(created);
    expect(await ensureStripePrice(fake(async () => ({ ...good, product: "prod_other" })), price)).toEqual(created);
    expect(await ensureStripePrice(fake(async () => { throw { code: "resource_missing" }; }), price)).toEqual(created);
  });
  it("doesn't hide other Stripe errors", async () => {
    await expect(ensureStripePrice(fake(async () => { throw { code: "rate_limit" }; }), price)).rejects.toEqual({ code: "rate_limit" });
  });
  it("charges the amount shown on the site", () => {
    expect(planPriceParams({ ...price, billing_interval: "year", amount_pence: 6000 }))
      .toMatchObject({ currency: "gbp", unit_amount: 6000, recurring: { interval: "year" } });
  });
});

describe("customers and the portal", () => {
  it("notices deleted customers and ones from the other mode", async () => {
    const at = (retrieve: () => Promise<{ deleted?: boolean }>) => customerExists({ customers: { retrieve } }, "cus_1");
    expect(await at(async () => ({}))).toBe(true);
    expect(await at(async () => ({ deleted: true }))).toBe(false);
    expect(await at(async () => { throw { code: "resource_missing" }; })).toBe(false);
  });
  it("lets businesses cancel and links the legal pages", () => {
    const c = portalConfigurationParams("https://example.org/");
    expect(c.features.subscription_cancel).toEqual({ enabled: true, mode: "at_period_end" });
    expect(c.business_profile.terms_of_service_url).toBe("https://example.org/en/terms/");
  });
});

describe("subscriptionArgs", () => {
  const base = {
    id: "sub_1",
    status: "active",
    customer: "cus_1",
    metadata: { organisation_id: org },
    items: { data: [{ current_period_end: 1767225600, price: { id: "price_1" } }] },
  };
  it("maps a subscription", () => {
    const r = subscriptionArgs(base, 1766000000);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.args.p_org).toBe(org);
    expect(r.args.p_price).toBe("price_1");
    expect(r.args.p_customer).toBe("cus_1");
    expect(r.args.p_period_end).toBe(new Date(1767225600 * 1000).toISOString());
    expect(r.args.p_cancel_at_period_end).toBe(false);
  });
  it("accepts an expanded customer", () => {
    const r = subscriptionArgs({ ...base, customer: { id: "cus_2" } }, 1);
    expect(r.ok && r.args.p_customer).toBe("cus_2");
  });
  it("needs an organisation and a price", () => {
    expect(subscriptionArgs({ ...base, metadata: {} }, 1)).toEqual({ ok: false, error: "missing_organisation" });
    expect(subscriptionArgs({ ...base, items: { data: [] } }, 1)).toEqual({ ok: false, error: "missing_price" });
  });
});

describe("invoiceStatus", () => {
  it("maps invoice events", () => {
    expect(invoiceStatus("invoice.payment_failed", "open")).toBe("failed");
    expect(invoiceStatus("invoice.paid", "paid")).toBe("paid");
    expect(invoiceStatus("invoice.finalized", "draft")).toBe("open");
  });
});

describe("returnUrl", () => {
  it("builds a locale-safe return address", () => {
    expect(returnUrl("https://example.org/", "cy", org, "success")).toBe(
      `https://example.org/cy/account/business/?org=${org}&checkout=success`,
    );
    expect(returnUrl("https://example.org", "fr", org, "cancelled")).toContain("/en/account/business/");
  });
});

describe("discount codes for Stripe", () => {
  const promo = {
    code: "MON-1A2B3C4D", percent_off: 15, duration: "repeating" as const, duration_months: 3,
    max_redemptions: 2, times_redeemed: 1, expires_at: "2027-03-01T00:00:00.000Z", organisation_id: "org",
  };
  it("maps a business-only code to a customer-restricted promotion code", () => {
    const p = promoStripeParams(promo, "cus_1");
    expect(p.coupon).toMatchObject({ percent_off: 15, duration: "repeating", duration_in_months: 3, name: "MON-1A2B3C4D" });
    expect(p.promotionCode).toMatchObject({ code: "MON-1A2B3C4D", max_redemptions: 1, customer: "cus_1" });
    expect(p.promotionCode.expires_at).toBe(Math.floor(Date.parse(promo.expires_at) / 1000));
  });
  it("leaves open codes unrestricted", () => {
    const p = promoStripeParams({ ...promo, duration: "once", duration_months: null, max_redemptions: null, expires_at: null, organisation_id: null }, "cus_1");
    expect(p.coupon).not.toHaveProperty("duration_in_months");
    expect(p.promotionCode).not.toHaveProperty("customer");
    expect(p.promotionCode).not.toHaveProperty("max_redemptions");
  });
  it("reads redemptions from a Checkout session", () => {
    expect(promoRedemptions({ discounts: [{ promotion_code: "promo_1" }, { promotion_code: { id: "promo_2" } }, { promotion_code: null }] }))
      .toEqual(["promo_1", "promo_2"]);
    expect(promoRedemptions({})).toEqual([]);
  });
});

import { partnerCouponParams } from "../../supabase/functions/_shared/billing";

describe("partnerCouponParams", () => {
  it("makes one repeating coupon per percentage and length", () => {
    const c = partnerCouponParams(20, 12);
    expect(c).toMatchObject({ id: "puffin-pass-partner-20-12", percent_off: 20, duration: "repeating", duration_in_months: 12 });
  });
});

describe("first payment after a free plan", () => {
  const now = Date.parse("2027-01-10T12:00:00Z");
  const iso = (hours: number) => new Date(now + hours * 3600_000).toISOString();
  it("waits until the free plan ends", () => {
    expect(trialEnd(iso(24 * 90), now)).toBe((now + 24 * 90 * 3600_000) / 1000);
  });
  it("gives Stripe its 48 hours' notice and keeps to its two-year limit", () => {
    expect(trialEnd(iso(5), now)).toBe((now + 49 * 3600_000) / 1000);
    expect(trialEnd(iso(24 * 5000), now)).toBe((now + 729 * 24 * 3600_000) / 1000);
  });
  it("is straight away with no free time left", () => {
    expect(trialEnd(null, now)).toBeNull();
    expect(trialEnd("", now)).toBeNull();
    expect(trialEnd(iso(-1), now)).toBeNull();
  });
});
