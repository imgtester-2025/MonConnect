import { describe, expect, it } from "vitest";
import { invoiceStatus, promoRedemptions, promoStripeParams, returnUrl, stripeKeyProblem, subscriptionArgs } from "../../supabase/functions/_shared/billing";

const org = "0b6f8c3e-1d2a-4b5c-9e8f-123456789abc";

describe("stripeKeyProblem", () => {
  it("refuses live and missing keys", () => {
    expect(stripeKeyProblem(undefined)).toBe("missing");
    expect(stripeKeyProblem("sk_live_abc")).toBe("live_key_refused");
    expect(stripeKeyProblem("rk_live_abc")).toBe("live_key_refused");
    expect(stripeKeyProblem("sk_test_abc")).toBeNull();
    expect(stripeKeyProblem("rk_test_abc")).toBeNull();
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
