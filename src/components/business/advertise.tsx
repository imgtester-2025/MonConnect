"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Notice } from "@/components/auth/field";
import { FeatureList, type PlanInfo } from "@/components/business/plan";
import { usePledgePercent } from "@/components/transparency";
import { useSiteState } from "@/components/site-state";
import { localName, type Named } from "@/components/marketplace/shared";
import { FoundingBanner } from "@/components/business/founding";
import { PlanPrice } from "@/components/business/prices";
import { formatPence } from "@/lib/business/model";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

interface Placement extends Named {
  code: string;
  width: number;
  height: number;
  mobile_width: number | null;
  mobile_height: number | null;
  max_active: number;
  price_note_en: string | null;
  price_note_cy: string | null;
  monthly_pence: number | null;
  premium: boolean;
}

/** Plans, prices and placements, read from the database so nothing commercial is hardcoded. */
export function Advertise({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const [plans, setPlans] = useState<PlanInfo[] | null>(null);
  const [placements, setPlacements] = useState<Placement[]>([]);
  const [billingOn, setBillingOn] = useState(false);
  const { charity } = useSiteState();
  const pledge = usePledgePercent();
  const a = t.business.advertise;
  const f = t.founding.prices;

  useEffect(() => {
    if (!supabase) return;
    void Promise.all([
      supabase.from("subscription_plans")
        .select("code, kind, name_en, name_cy, description_en, description_cy, rank, entitlements:plan_entitlements(feature, limit_value), prices:plan_prices(id, billing_interval, amount_pence, trial_days, stripe_price_id, active)")
        .order("rank"),
      supabase.from("placements").select("code, name_en, name_cy, width, height, mobile_width, mobile_height, max_active, price_note_en, price_note_cy, monthly_pence, premium").eq("active", true).order("monthly_pence").order("code"),
      supabase.from("feature_flags").select("enabled").eq("key", "billing.enabled").maybeSingle(),
    ]).then(([pl, pc, flag]) => {
      setBillingOn(Boolean((flag.data as { enabled: boolean } | null)?.enabled));
      setPlans((pl.data ?? []) as unknown as PlanInfo[]);
      setPlacements((pc.data ?? []) as Placement[]);
    });
  }, [supabase]);

  if (!supabase) return <Notice tone="info">{a.unavailable}</Notice>;
  if (!plans) return <p className="text-slate-600">{t.admin.common.loading}</p>;

  const name = (x: { name_en: string; name_cy: string }) => (locale === "cy" ? x.name_cy : x.name_en);
  const directory = plans.filter((x) => x.kind === "directory");
  const advertising = plans.filter((x) => x.kind === "advertising");
  // The lowest plan that includes a banner in the standard spaces.
  const bannerPlan = directory.find((x) => x.entitlements.some((e) => e.feature === "banner_placements"));
  const cheapest = Math.min(...placements.flatMap((x) => x.monthly_pence ?? []));

  return (
    <div className="space-y-10">
      <FoundingBanner locale={locale} t={t} />
      <section>
        <h2 className="text-2xl font-bold text-sea-900">{a.plansTitle}</h2>
        {!billingOn && <div className="mt-3" data-not-on-sale><Notice tone="info">{f.notOnSale}</Notice></div>}
        <ul className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {directory.map((plan) => (
            <li key={plan.code} className="flex flex-col rounded-xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
              <p className="text-lg font-bold text-sea-900">{name(plan)}</p>
              <PlanPrice plan={plan} locale={locale} t={t} />
              <p className="mt-2 text-sm text-slate-700">{locale === "cy" ? plan.description_cy : plan.description_en}</p>
              <FeatureList ctx={{ t }} plan={plan} />
            </li>
          ))}
        </ul>
      </section>

      {advertising.length > 0 && (
        <section>
          <h2 className="text-2xl font-bold text-sea-900">{a.advertisingTitle}</h2>
          <ul className="mt-4 grid gap-4 md:grid-cols-2">
            {advertising.map((plan) => (
              <li key={plan.code} className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
                <p className="text-lg font-bold text-sea-900">{name(plan)}</p>
                <p className="font-semibold text-teal-700">{Number.isFinite(cheapest) ? format(f.fromMonth, { price: formatPence(cheapest, locale) }) : f.onRequest}</p>
                <p className="mt-2 text-sm text-slate-700">{locale === "cy" ? plan.description_cy : plan.description_en}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 className="text-2xl font-bold text-sea-900">{a.placementsTitle}</h2>
        <p className="mt-2 max-w-3xl text-slate-700">{f.spacesIntro}</p>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {placements.map((pl) => {
            const note = locale === "cy" ? pl.price_note_cy : pl.price_note_en;
            return (
              <li key={pl.code} className="rounded-xl bg-white p-4 text-sm shadow-sm ring-1 ring-slate-200">
                <p className="font-semibold text-sea-900">{localName(pl, locale)}</p>
                <p className="text-lg font-bold text-teal-700">{pl.monthly_pence ? format(f.aMonth, { price: formatPence(pl.monthly_pence, locale) }) : f.onRequest}</p>
                {(pl.premium || bannerPlan) && <p className="font-semibold text-slate-700">{pl.premium || !bannerPlan ? f.separate : format(f.included, { plan: name(bannerPlan) })}</p>}
                <p>{format(a.size, { width: pl.width, height: pl.height })}</p>
                {pl.mobile_width && <p>{format(a.mobileSize, { width: pl.mobile_width, height: pl.mobile_height ?? 0 })}</p>}
                <p className="text-slate-600">{format(a.maxActive, { count: pl.max_active })}</p>
                {note && <p className="mt-1 text-slate-700">{note}</p>}
              </li>
            );
          })}
        </ul>
        {billingOn && (
          <p className="mt-4 text-slate-700">
            {f.book} <Link href={`${href(locale, "account/messages")}?box=team&new=1`} className="font-semibold text-teal-700 underline">{f.bookLink}</Link>
          </p>
        )}
      </section>

      <section className="rounded-xl bg-white p-5 shadow-sm">
        <h2 className="text-xl font-bold text-sea-900">{a.rulesTitle}</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-800">
          <li>{a.rule1}</li>
          <li>{a.rule2}</li>
          <li>{a.rule3}</li>
          <li>{a.rule4}</li>
          {charity && pledge !== null && (
            <li>
              {format(t.business.transparency.advertiseNote, { percent: pledge })}{" "}
              <Link href={href(locale, "transparency")} className="font-semibold text-teal-700 underline">{t.business.transparency.title}</Link>
            </li>
          )}
        </ul>
        <Link href={href(locale, "account/business")} className="mt-4 inline-block rounded-md bg-teal-600 px-5 py-2.5 font-semibold text-white hover:bg-teal-700">
          {a.cta}
        </Link>
      </section>
    </div>
  );
}
