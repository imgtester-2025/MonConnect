"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Notice } from "@/components/auth/field";
import { FeatureList, type PlanInfo } from "@/components/business/plan";
import { usePledgePercent } from "@/components/transparency";
import { localName, type Named } from "@/components/marketplace/shared";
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
}

/** Plans, prices and placements, read from the database so nothing commercial is hardcoded. */
export function Advertise({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const [plans, setPlans] = useState<PlanInfo[] | null>(null);
  const [placements, setPlacements] = useState<Placement[]>([]);
  const pledge = usePledgePercent();
  const a = t.business.advertise;
  const p = t.business.plan;

  useEffect(() => {
    if (!supabase) return;
    void Promise.all([
      supabase.from("subscription_plans")
        .select("code, kind, name_en, name_cy, description_en, description_cy, rank, entitlements:plan_entitlements(feature, limit_value), prices:plan_prices(id, billing_interval, amount_pence, trial_days, stripe_price_id, active)")
        .order("rank"),
      supabase.from("placements").select("code, name_en, name_cy, width, height, mobile_width, mobile_height, max_active, price_note_en, price_note_cy").order("code"),
    ]).then(([pl, pc]) => {
      setPlans((pl.data ?? []) as unknown as PlanInfo[]);
      setPlacements((pc.data ?? []) as Placement[]);
    });
  }, [supabase]);

  if (!supabase) return <Notice tone="info">{a.unavailable}</Notice>;
  if (!plans) return <p className="text-slate-600">{t.admin.common.loading}</p>;

  const name = (x: { name_en: string; name_cy: string }) => (locale === "cy" ? x.name_cy : x.name_en);
  const directory = plans.filter((x) => x.kind === "directory");
  const advertising = plans.filter((x) => x.kind === "advertising");

  return (
    <div className="space-y-10">
      <section>
        <h2 className="text-2xl font-bold text-sea-900">{a.plansTitle}</h2>
        <ul className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {directory.map((plan) => {
            const price = plan.prices.find((x) => x.active && x.billing_interval === "month");
            return (
              <li key={plan.code} className="flex flex-col rounded-xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
                <p className="text-lg font-bold text-sea-900">{name(plan)}</p>
                <p className="text-2xl font-bold text-teal-700">
                  {price?.amount_pence ? format(p.perMonth, { price: formatPence(price.amount_pence, locale) }) : p.free}
                </p>
                <p className="mt-2 text-sm text-slate-700">{locale === "cy" ? plan.description_cy : plan.description_en}</p>
                <FeatureList ctx={{ t }} plan={plan} />
              </li>
            );
          })}
        </ul>
      </section>

      {advertising.length > 0 && (
        <section>
          <h2 className="text-2xl font-bold text-sea-900">{a.advertisingTitle}</h2>
          <ul className="mt-4 grid gap-4 md:grid-cols-2">
            {advertising.map((plan) => (
              <li key={plan.code} className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
                <p className="text-lg font-bold text-sea-900">{name(plan)}</p>
                <p className="font-semibold text-teal-700">{p.byArrangement}</p>
                <p className="mt-2 text-sm text-slate-700">{locale === "cy" ? plan.description_cy : plan.description_en}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 className="text-2xl font-bold text-sea-900">{a.placementsTitle}</h2>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {placements.map((pl) => {
            const note = locale === "cy" ? pl.price_note_cy : pl.price_note_en;
            return (
              <li key={pl.code} className="rounded-xl bg-white p-4 text-sm shadow-sm ring-1 ring-slate-200">
                <p className="font-semibold text-sea-900">{localName(pl, locale)}</p>
                <p>{format(a.size, { width: pl.width, height: pl.height })}</p>
                {pl.mobile_width && <p>{format(a.mobileSize, { width: pl.mobile_width, height: pl.mobile_height ?? 0 })}</p>}
                <p className="text-slate-600">{format(a.maxActive, { count: pl.max_active })}</p>
                {note && <p className="mt-1 text-slate-700">{note}</p>}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="rounded-xl bg-white p-5 shadow-sm">
        <h2 className="text-xl font-bold text-sea-900">{a.rulesTitle}</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-800">
          <li>{a.rule1}</li>
          <li>{a.rule2}</li>
          <li>{a.rule3}</li>
          <li>{a.rule4}</li>
          {pledge !== null && (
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
