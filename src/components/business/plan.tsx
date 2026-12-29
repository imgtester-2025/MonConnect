"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Notice } from "@/components/auth/field";
import { buttonPrimary, buttonSecondary } from "@/components/admin/ui";
import type { OrgContext } from "@/components/business/dashboard";
import { FoundingBadge, FoundingBanner } from "@/components/business/founding";
import { formatDay } from "@/components/marketplace/shared";
import { PlanPrice } from "@/components/business/prices";
import { monthsText } from "@/lib/business/founding";
import { features, formatPence, isPlanLive, planPrice, UNLIMITED, type SubscriptionStatus } from "@/lib/business/model";
import { format } from "@/lib/i18n";
import { getSupabase } from "@/lib/supabase/client";

export interface PlanInfo {
  code: string;
  kind: "directory" | "advertising";
  name_en: string;
  name_cy: string;
  description_en: string;
  description_cy: string;
  rank: number;
  entitlements: { feature: string; limit_value: number | null }[];
  prices: { id: string; billing_interval: "month" | "year"; amount_pence: number | null; trial_days: number; stripe_price_id: string | null; active: boolean }[];
}

interface PromoRow {
  code: string;
  percent_off: number;
  applies_to: "advertising" | "directory" | "any";
  duration: "once" | "repeating" | "forever";
  duration_months: number | null;
  max_redemptions: number | null;
  times_redeemed: number;
  expires_at: string | null;
}

interface Subscription {
  id: string;
  plan_code: string;
  status: SubscriptionStatus;
  source: "stripe" | "manual";
  current_period_end: string | null;
  cancel_at_period_end: boolean;
}

type ErrorCode = keyof OrgContext["t"]["business"]["plan"]["errors"];

async function functionError(error: unknown): Promise<ErrorCode> {
  const context = (error as { context?: Response } | null)?.context;
  const body = context && typeof context.json === "function" ? await context.json().catch(() => null) : null;
  const code = (body as { error?: string } | null)?.error;
  const known: ErrorCode[] = [
    "billing_unavailable", "billing_disabled", "live_key_refused", "price_unavailable", "not_allowed", "no_billing_account",
    "promo_invalid", "promo_expired", "promo_used_up", "promo_wrong_plan", "promo_unavailable",
  ];
  return known.includes(code as ErrorCode) ? (code as ErrorCode) : "generic";
}

export function PlanPanel({ ctx }: { ctx: OrgContext }) {
  const supabase = getSupabase()!;
  const checkout = useSearchParams().get("checkout");
  const [subs, setSubs] = useState<Subscription[] | null>(null);
  const [billingOn, setBillingOn] = useState<boolean | null>(null);
  const [isLive, setIsLive] = useState(false);
  const [founder, setFounder] = useState<{ started_at: string | null; months: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [codes, setCodes] = useState<PromoRow[]>([]);
  const [promo, setPromo] = useState("");
  const [partner, setPartner] = useState<{ percent: number; months: number; eligible: boolean } | null>(null);
  const p = ctx.t.business.plan;
  const name = (plan: { name_en: string; name_cy: string }) => (ctx.locale === "cy" ? plan.name_cy : plan.name_en);
  const canManage = ctx.role !== "editor";

  useEffect(() => {
    void Promise.all([
      supabase.from("subscriptions").select("id, plan_code, status, source, current_period_end, cancel_at_period_end")
        .eq("organisation_id", ctx.org.id).order("created_at", { ascending: false }),
      supabase.from("feature_flags").select("enabled").eq("key", "billing.enabled").maybeSingle(),
      // Only codes given to this business are visible here (row-level security).
      supabase.from("promo_codes").select("code, percent_off, applies_to, duration, duration_months, max_redemptions, times_redeemed, expires_at")
        .eq("organisation_id", ctx.org.id).eq("active", true),
      supabase.rpc("pass_partner_discount", { p_org: ctx.org.id }),
      supabase.from("launch_state").select("environment").maybeSingle(),
      supabase.from("founding_members").select("started_at, months").eq("organisation_id", ctx.org.id).maybeSingle(),
    ]).then(([s, f, k, d, l, m]) => {
      setFounder((m.data ?? null) as typeof founder);
      setIsLive((l.data as { environment: string } | null)?.environment === "live");
      setPartner((d.data ?? null) as typeof partner);
      const now = Date.now();
      setCodes(((k.data ?? []) as PromoRow[]).filter((c) =>
        (!c.expires_at || Date.parse(c.expires_at) > now) && (c.max_redemptions === null || c.times_redeemed < c.max_redemptions)));
      setSubs((s.data ?? []) as Subscription[]);
      setBillingOn(Boolean((f.data as { enabled: boolean } | null)?.enabled));
    });
  }, [supabase, ctx.org.id]);

  if (!subs || billingOn === null) return <p className="text-slate-600">{ctx.t.admin.common.loading}</p>;

  const live = subs.filter((s) => isPlanLive(s));
  const paying = live.filter((s) => s.source === "stripe");
  // A free plan with an end date: what happens then, and whether choosing now keeps the free time.
  const free = paying.length === 0 ? live.find((s) => s.source === "manual" && s.current_period_end) : undefined;
  const freePlan = free && ctx.plans.find((x) => x.code === free.plan_code);
  const fp = ctx.t.founding.panel;
  const hasStripe = subs.some((s) => s.source === "stripe");

  async function startCheckout(priceId: string) {
    setError(null);
    setBusy(true);
    const { data, error: err } = await supabase.functions.invoke("billing-checkout", {
      body: { organisationId: ctx.org.id, priceId, locale: ctx.locale, ...(promo.trim() ? { promoCode: promo.trim() } : {}) },
    });
    setBusy(false);
    const url = (data as { url?: string } | null)?.url;
    if (err || !url || !url.startsWith("https://checkout.stripe.com/")) {
      return setError(p.errors[err ? await functionError(err) : "generic"]);
    }
    window.location.assign(url);
  }

  async function openPortal() {
    setError(null);
    setBusy(true);
    const { data, error: err } = await supabase.functions.invoke("billing-portal", { body: { organisationId: ctx.org.id, locale: ctx.locale } });
    setBusy(false);
    const url = (data as { url?: string } | null)?.url;
    if (err || !url || !url.startsWith("https://billing.stripe.com/")) {
      return setError(p.errors[err ? await functionError(err) : "generic"]);
    }
    window.location.assign(url);
  }

  return (
    <div className="space-y-6">
      {checkout === "success" && <Notice tone="info">{p.checkoutSuccess}</Notice>}
      {checkout === "cancelled" && <Notice tone="info">{p.checkoutCancelled}</Notice>}
      {partner && partner.percent > 0 && (
        <p className="rounded-xl bg-sun-300/60 p-4 text-sm font-semibold text-sea-900" data-pass-partner={partner.eligible ? "yes" : "no"}>
          {format(partner.eligible ? ctx.t.pass.business.partnerOn : ctx.t.pass.business.partnerHint, { percent: partner.percent, months: partner.months })}
        </p>
      )}

      <section className="rounded-xl bg-white p-5 shadow-sm">
        <h3 className="flex flex-wrap items-center gap-2 text-lg font-bold text-sea-900">{p.current} {founder && <FoundingBadge t={ctx.t} />}</h3>
        {live.length === 0 ? (
          <p className="mt-2">{p.basicFree}</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {live.map((s) => {
              const plan = ctx.plans.find((x) => x.code === s.plan_code);
              return (
                <li key={s.id} className="rounded-lg bg-sand-100 p-3">
                  <p className="font-semibold">{plan ? name(plan) : s.plan_code} · {p.status[s.status]}</p>
                  {s.current_period_end && (
                    <p className="text-sm text-slate-700">
                      {format(s.cancel_at_period_end || s.source === "manual" ? p.ends : p.renews, { date: formatDay(s.current_period_end, ctx.locale) })}
                    </p>
                  )}
                  {s.status === "complimentary" && <p className="text-sm text-slate-700">{p.complimentary}</p>}
                  {s.status === "past_due" && <p className="text-sm text-alert-700">{p.pastDue}</p>}
                </li>
              );
            })}
          </ul>
        )}
        {free?.current_period_end && (
          <div className="mt-3 rounded-lg bg-sun-300/60 p-3 text-sea-900" data-free-plan>
            <p className="font-semibold">{format(fp.title, { date: formatDay(free.current_period_end, ctx.locale) })}</p>
            {founder && !founder.started_at && <p className="text-sm">{fp.pending}</p>}
            <p className="text-sm">{fp.after}</p>
            {billingOn && freePlan?.kind === "directory" && (
              <p className="text-sm">{format(fp.keepTime, { plan: name(freePlan), date: formatDay(free.current_period_end, ctx.locale) })}</p>
            )}
          </div>
        )}
        {founder && !founder.started_at && live.some((s) => s.source === "manual" && !s.current_period_end) && (
          <div className="mt-3 rounded-lg bg-sun-300/60 p-3 text-sea-900" data-free-plan-waiting>
            <p className="font-semibold">{format(fp.launchTitle, { months: monthsText(ctx.t, founder.months) })}</p>
            <p className="text-sm">{fp.launchBody}</p>
            <p className="text-sm">{fp.launchAfter}</p>
          </div>
        )}
        {founder && live.length === 0 && <p className="mt-2 text-sm text-slate-700">{fp.kept}</p>}
        {hasStripe && canManage && (
          <button type="button" className={`${buttonSecondary} mt-3`} disabled={busy} onClick={() => void openPortal()}>{p.manage}</button>
        )}
      </section>

      {!founder && paying.length === 0 && canManage && <FoundingBanner locale={ctx.locale} t={ctx.t} />}

      {codes.length > 0 && (
        <section className="rounded-xl bg-white p-5 shadow-sm">
          <h3 className="text-lg font-bold text-sea-900">{p.yourCodes}</h3>
          <ul className="mt-2 space-y-1 text-sm">
            {codes.map((c) => (
              <li key={c.code}>
                <code className="rounded bg-sand-100 px-1.5 py-0.5 font-mono font-semibold">{c.code}</code>{" "}
                {format(p.codeOff, { percent: c.percent_off })} · {p.codeAppliesTo[c.applies_to]} ·{" "}
                {format(p.codeDuration[c.duration], { months: c.duration_months ?? 0 })}
                {c.expires_at && <> · {format(p.codeUntil, { date: formatDay(c.expires_at, ctx.locale) })}</>}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-slate-600">{p.codeHint}</p>
        </section>
      )}

      <section className="space-y-3">
        <h3 className="text-lg font-bold text-sea-900">{p.choose}</h3>
        {billingOn && canManage && (
          <label className="block max-w-xs text-sm font-medium text-slate-800">
            {p.promoLabel}
            <input value={promo} onChange={(e) => setPromo(e.target.value.toUpperCase())} maxLength={40} autoComplete="off"
              className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-slate-900 focus:border-teal-600" />
          </label>
        )}
        {billingOn ? !isLive && <Notice tone="info">{p.testMode}</Notice> : <Notice tone="info">{p.billingOff}</Notice>}
        {!canManage && <p className="text-sm text-slate-600">{p.managersOnly}</p>}
        {error && <p role="alert" className="rounded-md bg-alert-100 p-3 text-sm text-alert-700">{error}</p>}
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {ctx.plans.filter((x) => x.kind === "directory").map((plan) => {
            const month = planPrice(plan.prices, "month");
            const year = planPrice(plan.prices, "year");
            // A free plan can still be chosen, to carry on with it when the free time ends.
            const sold = canManage && billingOn && !paying.some((s) => s.plan_code === plan.code);
            const button = (price: { id: string; amount_pence: number } | null, label: string, style: string) => price && (
              <button type="button" className={style} disabled={busy} onClick={() => void startCheckout(price.id)}>
                {format(label, { plan: name(plan), price: formatPence(price.amount_pence, ctx.locale) })}
              </button>
            );
            const current = live.some((s) => s.plan_code === plan.code) || (plan.code === "basic" && live.length === 0);
            return (
              <li key={plan.code} className={`flex flex-col rounded-xl bg-white p-4 shadow-sm ring-1 ${current ? "ring-2 ring-teal-600" : "ring-slate-200"}`}>
                <p className="text-lg font-bold text-sea-900">{name(plan)}</p>
                <PlanPrice plan={plan} locale={ctx.locale} t={ctx.t} />
                <p className="mt-1 text-sm text-slate-700">{ctx.locale === "cy" ? plan.description_cy : plan.description_en}</p>
                <FeatureList ctx={ctx} plan={plan} />
                {sold && (month || year) && (
                  <div className="mt-auto flex flex-col gap-2">
                    {button(month, ctx.t.founding.prices.chooseMonth, buttonPrimary)}
                    {button(year, ctx.t.founding.prices.chooseYear, buttonSecondary)}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

export function FeatureList({ ctx, plan }: { ctx: Pick<OrgContext, "t">; plan: PlanInfo }) {
  const p = ctx.t.business.plan;
  return (
    <ul className="my-3 space-y-1 text-sm">
      {[...plan.entitlements].sort((a, b) => features.indexOf(a.feature as never) - features.indexOf(b.feature as never)).map((e) => {
        const label = p.features[e.feature as keyof typeof p.features];
        if (!label) return null;
        return (
          <li key={e.feature} className="flex gap-2">
            <span aria-hidden="true" className="text-teal-700">✓</span>
            <span>{label}{e.limit_value !== null && e.limit_value < UNLIMITED && (
              <> ({format(e.feature === "banner_placements" ? ctx.t.founding.prices.atATime : p.upTo, { count: e.limit_value })})</>
            )}</span>
          </li>
        );
      })}
    </ul>
  );
}
