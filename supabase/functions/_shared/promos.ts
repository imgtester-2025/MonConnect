// Keeps Stripe's promotion codes the same as the site's discount codes, so a code works whether it is
// typed on the Plan page or on Stripe's own payment page. Unit tested in tests/unit/promos.test.ts.
import { ensurePlanProduct, isMissing, planProductId, promoStripeParams, type PromoForCheckout, type StripeProductsLike } from "./billing.ts";

export interface SitePromo extends PromoForCheckout {
  active: boolean;
  applies_to: "advertising" | "directory" | "any";
  stripe_promotion_code_id: string | null;
}

export interface SoldPlan {
  code: string;
  name: string;
  advertising: boolean;
}

interface StripePromo {
  id: string;
  active: boolean;
  customer?: string | { id: string } | null;
  max_redemptions?: number | null;
  times_redeemed?: number;
  expires_at?: number | null;
  metadata?: Record<string, string> | null;
}

type Params = ReturnType<typeof promoStripeParams>;

/** The Stripe calls used here, so they can be tested without Stripe. */
export interface StripePromosLike extends StripeProductsLike {
  coupons: { create(params: Params["coupon"] & { id: string; applies_to?: { products: string[] } }): Promise<{ id: string }> };
  promotionCodes: {
    list(params: { active: boolean; limit: number }): AsyncIterable<StripePromo>;
    retrieve(id: string): Promise<StripePromo>;
    update(id: string, params: { active: boolean }): Promise<{ id: string }>;
    create(params: Params["promotionCode"] & { coupon: string }): Promise<{ id: string }>;
  };
}

export interface SyncResult {
  /** Site code to Stripe promotion-code id, for every code that can be used in Stripe now. */
  ready: Map<string, string>;
  /** Codes for one business that hasn't started a payment yet: they are copied when it does. */
  waiting: string[];
  failed: string[];
}

export function promoUsable(p: SitePromo, now = Date.now()): boolean {
  return p.active && (!p.expires_at || Date.parse(p.expires_at) > now)
    && (p.max_redemptions === null || p.times_redeemed < p.max_redemptions);
}

const customerId = (p: StripePromo) => (typeof p.customer === "string" ? p.customer : p.customer?.id ?? null);

/**
 * Creates what is missing in Stripe and switches off what the site has switched off or deleted.
 * `known` is every code on the site; copies of any other site code are switched off. Null skips that.
 * One failing code doesn't stop the others; an error reading Stripe's list is thrown.
 */
export async function syncPromos(
  stripe: StripePromosLike, promos: SitePromo[], plans: SoldPlan[], customers: Map<string, string>,
  known: Set<string> | null,
  save: (code: string, coupon: string, promotion: string) => Promise<void>, now = Date.now(),
): Promise<SyncResult> {
  const result: SyncResult = { ready: new Map(), waiting: [], failed: [] };
  const fail = (code: string, err: unknown) => {
    console.error(`Discount code ${code} not brought up to date in Stripe:`, (err as Error)?.message ?? err);
    result.failed.push(code);
  };
  const inStripe = new Map<string, StripePromo[]>();
  for await (const p of stripe.promotionCodes.list({ active: true, limit: 100 })) {
    const code = p.metadata?.mon_connect_code;
    if (code) inStripe.set(code, [...(inStripe.get(code) ?? []), p]);
  }

  for (const [code, copies] of inStripe) {
    if (!known || known.has(code)) continue;
    try {
      for (const p of copies) await stripe.promotionCodes.update(p.id, { active: false });
    } catch (err) {
      fail(code, err);
    }
  }

  for (const promo of promos) {
    try {
      const customer = promo.organisation_id ? customers.get(promo.organisation_id) ?? null : null;
      const waiting = Boolean(promo.organisation_id && !customer);
      const usable = promoUsable(promo, now);
      let id: string | null = null;
      for (const p of inStripe.get(promo.code) ?? []) {
        // A copy tied to a billing account the business no longer uses is replaced.
        if (usable && !waiting && !id && customerId(p) === customer) id = p.id;
        else await stripe.promotionCodes.update(p.id, { active: false });
      }
      if (!usable) continue;
      if (waiting) {
        result.waiting.push(promo.code);
        continue;
      }
      if (id) {
        if (id !== promo.stripe_promotion_code_id) await save(promo.code, couponId(promo.code), id);
        result.ready.set(promo.code, id);
        continue;
      }

      const old = promo.stripe_promotion_code_id ? await find(stripe, promo.stripe_promotion_code_id) : null;
      if (old && customerId(old) === customer) {
        // Used up in Stripe before the site heard about it: never hand out extra uses.
        if (old.max_redemptions && (old.times_redeemed ?? 0) >= old.max_redemptions) continue;
        await stripe.promotionCodes.update(old.id, { active: true });
        result.ready.set(promo.code, old.id);
        continue;
      }

      const params = promoStripeParams(promo, customer);
      const coupon = await ensureCoupon(stripe, promo, params.coupon, plans);
      const created = await stripe.promotionCodes.create({ coupon, ...params.promotionCode });
      await save(promo.code, coupon, created.id);
      result.ready.set(promo.code, created.id);
    } catch (err) {
      fail(promo.code, err);
    }
  }
  return result;
}

const couponId = (code: string) => `site-${code}`;

async function find(stripe: StripePromosLike, id: string): Promise<StripePromo | null> {
  try {
    return await stripe.promotionCodes.retrieve(id);
  } catch (err) {
    if (isMissing(err)) return null;
    throw err;
  }
}

/** The id is fixed per code, so a repeated or simultaneous attempt never leaves a second coupon behind. */
async function ensureCoupon(stripe: StripePromosLike, promo: SitePromo, params: Params["coupon"], plans: SoldPlan[]): Promise<string> {
  const id = couponId(promo.code);
  let products: string[] | null = null;
  if (promo.applies_to !== "any") {
    const eligible = plans.filter((p) => p.advertising === (promo.applies_to === "advertising"));
    if (eligible.length === 0) throw new Error("no plan of this kind is on sale");
    for (const plan of eligible) await ensurePlanProduct(stripe, plan.code, plan.name);
    products = eligible.map((p) => planProductId(p.code));
  }
  try {
    await stripe.coupons.create({ ...params, id, ...(products ? { applies_to: { products } } : {}) });
  } catch (err) {
    if ((err as { code?: string } | null)?.code !== "resource_already_exists") throw err;
  }
  return id;
}
