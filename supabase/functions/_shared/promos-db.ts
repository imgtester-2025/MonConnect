// Reads the site's discount codes and copies them to Stripe (see promos.ts).
import type Stripe from "npm:stripe@17";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { syncPromos, type SitePromo, type SoldPlan, type StripePromosLike, type SyncResult } from "./promos.ts";

const most = 1000;

/** With `org`, copies only the codes that business could use; otherwise every code. Needs the service role. */
export async function syncSitePromos(stripe: Stripe, admin: SupabaseClient, org?: { id: string; customer: string }): Promise<SyncResult> {
  const codes = admin.from("promo_codes")
    .select("origin, code, percent_off, applies_to, organisation_id, duration, duration_months, max_redemptions, times_redeemed, expires_at, active, stripe_promotion_code_id")
    .order("created_at", { ascending: false }).limit(most);
  const [promos, prices, banners, customers] = await Promise.all([
    codes,
    admin.from("plan_prices").select("plan_code, plan:subscription_plans(name_en, active)").eq("active", true).gt("amount_pence", 0),
    admin.from("plan_entitlements").select("plan_code").eq("feature", "banner_placements"),
    org ? { data: [{ organisation_id: org.id, stripe_customer_id: org.customer }], error: null }
      : admin.from("billing_customers").select("organisation_id, stripe_customer_id"),
  ]);
  for (const r of [promos, prices, banners, customers]) if (r.error) throw new Error(r.error.message);

  const all = (promos.data ?? []) as (SitePromo & { origin: string })[];
  const wanted = all.filter((p) => p.origin !== "demo" && (!org || !p.organisation_id || p.organisation_id === org.id));
  const advertising = new Set((banners.data ?? []).map((b) => b.plan_code as string));
  const plans = new Map<string, SoldPlan>();
  for (const p of prices.data ?? []) {
    const plan = p.plan as unknown as { name_en: string; active: boolean } | null;
    if (plan?.active) plans.set(p.plan_code, { code: p.plan_code, name: plan.name_en, advertising: advertising.has(p.plan_code) });
  }
  return syncPromos(
    stripe as unknown as StripePromosLike, wanted, [...plans.values()],
    new Map((customers.data ?? []).map((c) => [c.organisation_id as string, c.stripe_customer_id as string])),
    // A list that may be cut short can't say what has been deleted.
    all.length < most ? new Set(all.map((p) => p.code)) : null,
    async (code, coupon, promotion) => {
      const { error } = await admin.rpc("billing_set_promo_stripe", { p_code: code, p_coupon: coupon, p_promotion: promotion });
      if (error) throw new Error(error.message);
    },
  );
}
