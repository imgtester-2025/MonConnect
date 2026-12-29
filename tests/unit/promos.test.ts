import { describe, expect, it, vi } from "vitest";
import { syncPromos, type SitePromo, type StripePromosLike } from "../../supabase/functions/_shared/promos";

const now = Date.parse("2026-12-30T12:00:00Z");
const base: SitePromo = {
  code: "MON-1", percent_off: 20, applies_to: "any", organisation_id: null, duration: "once", duration_months: null,
  max_redemptions: null, times_redeemed: 0, expires_at: null, active: true, stripe_promotion_code_id: null,
};
const plans = [
  { code: "enhanced", name: "Enhanced", advertising: false },
  { code: "premium", name: "Premium", advertising: false },
  { code: "island_advertiser", name: "Island Advertiser", advertising: true },
];
type Held = Awaited<ReturnType<StripePromosLike["promotionCodes"]["retrieve"]>>;

/** A small stand-in for Stripe that remembers its promotion codes. */
function fakeStripe(held: Held[] = []) {
  const products = new Set<string>();
  const missing = () => { throw { code: "resource_missing" }; };
  const stripe = {
    products: {
      retrieve: vi.fn(async (id: string) => (products.has(id) ? { id } : missing())),
      create: vi.fn(async (p: { id: string }) => { products.add(p.id); return p; }),
    },
    coupons: { create: vi.fn(async (p: { id: string }) => p) },
    promotionCodes: {
      list: async function* () { yield* held.filter((p) => p.active); },
      retrieve: vi.fn(async (id: string) => held.find((p) => p.id === id) ?? missing()),
      update: vi.fn(async (id: string, { active }: { active: boolean }) => { held.find((p) => p.id === id)!.active = active; return { id }; }),
      create: vi.fn(async (p: object) => { const made = { ...p, id: `promo_${held.length + 1}`, active: true } as Held; held.push(made); return made; }),
    },
  };
  return { stripe: stripe as typeof stripe & StripePromosLike, held };
}
const run = async (s: StripePromosLike, promos: SitePromo[], customers = new Map<string, string>(), known: Set<string> | null = null) => {
  const save = vi.fn(async () => {});
  return { ...(await syncPromos(s, promos, plans, customers, known, save, now)), save };
};

describe("syncPromos", () => {
  it("copies a new code once", async () => {
    const { stripe, held } = fakeStripe();
    const first = await run(stripe, [base]);
    expect(first.ready.get("MON-1")).toBe("promo_1");
    expect(first.save).toHaveBeenCalledWith("MON-1", "site-MON-1", "promo_1");
    const again = await run(stripe, [{ ...base, stripe_promotion_code_id: "promo_1" }]);
    expect(again.ready.get("MON-1")).toBe("promo_1");
    expect(held).toHaveLength(1);
  });

  it("limits advertising and directory codes to their plans", async () => {
    const { stripe } = fakeStripe();
    await run(stripe, [{ ...base, applies_to: "advertising" }, { ...base, code: "MON-2", applies_to: "directory" }, { ...base, code: "MON-3" }]);
    const limits = stripe.coupons.create.mock.calls.map(([p]) => (p as { applies_to?: unknown }).applies_to);
    expect(limits).toEqual([
      { products: ["hello-anglesey-island_advertiser"] }, { products: ["hello-anglesey-enhanced", "hello-anglesey-premium"] }, undefined,
    ]);
  });

  it("switches codes off in Stripe, and back on", async () => {
    const { stripe, held } = fakeStripe();
    await run(stripe, [base]);
    const stored = { ...base, stripe_promotion_code_id: "promo_1" };
    expect((await run(stripe, [{ ...stored, active: false }])).ready.size).toBe(0);
    expect(held[0].active).toBe(false);
    expect((await run(stripe, [stored])).ready.get("MON-1")).toBe("promo_1");
    expect(held).toEqual([expect.objectContaining({ active: true })]);
  });

  it("switches off codes the site has deleted, but not codes made in Stripe itself", async () => {
    const { stripe, held } = fakeStripe([{ id: "promo_own", active: true, metadata: {} }]);
    await run(stripe, [base, { ...base, code: "MON-2" }]);
    await run(stripe, [], new Map(), new Set(["MON-2"]));
    expect(held.map((p) => p.active)).toEqual([true, false, true]);
  });

  it("leaves out expired and used-up codes, including ones only Stripe knows are used up", async () => {
    const used: Held = { id: "promo_9", active: false, max_redemptions: 1, times_redeemed: 1 };
    const { stripe } = fakeStripe([used]);
    const r = await run(stripe, [
      { ...base, expires_at: "2026-12-29T00:00:00Z" }, { ...base, code: "MON-2", max_redemptions: 1, times_redeemed: 1 },
      { ...base, code: "MON-3", max_redemptions: 1, stripe_promotion_code_id: "promo_9" },
    ]);
    expect(r.ready.size).toBe(0);
    expect(stripe.promotionCodes.create).not.toHaveBeenCalled();
  });

  it("ties a business's code to its billing account, and waits until it has one", async () => {
    const { stripe, held } = fakeStripe();
    const code = { ...base, organisation_id: "org" };
    expect((await run(stripe, [code])).waiting).toEqual(["MON-1"]);
    await run(stripe, [code], new Map([["org", "cus_1"]]));
    expect(held[0]).toMatchObject({ customer: "cus_1" });
    const moved = await run(stripe, [{ ...code, stripe_promotion_code_id: "promo_1" }], new Map([["org", "cus_2"]]));
    expect(moved.ready.get("MON-1")).toBe("promo_2");
    expect(held.map((p) => p.active)).toEqual([false, true]);
  });

  it("replaces a copy that belongs to Stripe's other mode, and carries on past a failure", async () => {
    const { stripe } = fakeStripe();
    stripe.coupons.create.mockRejectedValueOnce({ code: "rate_limit" });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await run(stripe, [base, { ...base, code: "MON-2", stripe_promotion_code_id: "promo_test" }]);
    expect(r.failed).toEqual(["MON-1"]);
    expect([...r.ready.keys()]).toEqual(["MON-2"]);
  });
});
