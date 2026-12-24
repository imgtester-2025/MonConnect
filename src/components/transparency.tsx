"use client";

import { useEffect, useState } from "react";
import { Notice } from "@/components/auth/field";
import { formatDate } from "@/components/admin/ui";
import { DonationAccount } from "@/components/donations/shared";
import { DemoBadge } from "@/components/marketplace/shared";
import { formatPence } from "@/lib/business/model";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { getSupabase } from "@/lib/supabase/client";

interface CharityYear {
  year: number;
  name_en: string;
  name_cy: string;
  registered_number: string | null;
  website: string | null;
  description_en: string | null;
  description_cy: string | null;
  origin: "genuine" | "demo";
}

interface Tally {
  year: number;
  percent: number;
  environment: "demo" | "live";
  revenue_pence: number;
  pledged_pence: number;
  donated_pence: number;
  calculated_at: string;
}

/** Reads the pledge percentage from site settings; the tally only exists when an admin switches it on. */
export function usePledgePercent(): number | null {
  const supabase = getSupabase();
  const [pct, setPct] = useState<number | null>(null);
  useEffect(() => {
    if (!supabase) return;
    void supabase.from("site_settings").select("value").eq("key", "transparency.charity_percent").maybeSingle()
      .then(({ data }) => {
        const v = Number((data as { value: unknown } | null)?.value);
        setPct(Number.isFinite(v) && v > 0 ? v : null);
      });
  }, [supabase]);
  return pct;
}

export function Transparency({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const pct = usePledgePercent();
  const [years, setYears] = useState<CharityYear[] | null>(null);
  const [tally, setTally] = useState<Tally | null>(null);
  const tr = t.business.transparency;
  const year = new Date().getFullYear();

  useEffect(() => {
    if (!supabase) return;
    void Promise.all([
      supabase.from("charity_years").select("year, name_en, name_cy, registered_number, website, description_en, description_cy, origin").order("year", { ascending: false }),
      supabase.rpc("charity_tally"),
    ]).then(([y, tl]) => {
      setYears((y.data ?? []) as CharityYear[]);
      setTally((tl.data ?? null) as Tally | null);
    });
  }, [supabase]);

  if (!supabase) return <Notice tone="info">{tr.unavailable}</Notice>;
  if (years === null || pct === null) return <p className="text-slate-600">{t.admin.common.loading}</p>;

  const current = years.find((y) => y.year === year);
  const past = years.filter((y) => y.year < year);
  const name = (c: CharityYear) => (locale === "cy" ? c.name_cy : c.name_en);
  const money = (p: number) => formatPence(p, locale);

  return (
    <div className="space-y-6">
      <section className="rounded-xl bg-white p-6 shadow-sm">
        <p className="text-lg text-slate-800">{tr.intro}</p>
        <p className="mt-4 text-2xl font-bold text-teal-700">{format(tr.pledge, { percent: pct })}</p>
        <p className="mt-2 text-slate-800">{tr.rest}</p>
      </section>

      <section className="rounded-xl bg-white p-6 shadow-sm">
        <h2 className="text-xl font-bold text-sea-900">{format(tr.thisYear, { year })}</h2>
        {current ? (
          <div className="mt-2 space-y-1">
            <p className="flex flex-wrap items-center gap-2 text-lg font-semibold">
              {current.origin === "demo" && <DemoBadge t={t} />}
              {name(current)}
            </p>
            {current.registered_number && <p className="text-sm text-slate-600">{format(tr.registered, { number: current.registered_number })}</p>}
            {(locale === "cy" ? current.description_cy : current.description_en) && (
              <p className="text-slate-800">{locale === "cy" ? current.description_cy : current.description_en}</p>
            )}
            {current.website && (
              <a href={current.website} target="_blank" rel="noopener noreferrer" className="inline-block font-semibold text-teal-700 underline">{tr.visit}</a>
            )}
          </div>
        ) : (
          <p className="mt-2 text-slate-700">{format(tr.notChosen, { year })}</p>
        )}
      </section>

      {tally && (
        <section className="rounded-xl bg-white p-6 shadow-sm" aria-labelledby="tally-heading">
          <h2 id="tally-heading" className="text-xl font-bold text-sea-900">{format(tr.tallyTitle, { year: tally.year })}</h2>
          {tally.environment === "demo" || (tally.revenue_pence === 0 && tally.donated_pence === 0) ? (
            <p className="mt-2 rounded-md bg-amber-50 p-3 text-sm text-amber-950">{tr.tallyNotStarted}</p>
          ) : (
            <>
              <dl className="mt-3 grid gap-3 sm:grid-cols-3">
                {([[tr.revenue, tally.revenue_pence], [format(tr.pledged, { percent: tally.percent }), tally.pledged_pence], [tr.donated, tally.donated_pence]] as const).map(([label, value]) => (
                  <div key={label} className="rounded-lg bg-sand-100 p-4">
                    <dt className="text-sm text-slate-600">{label}</dt>
                    <dd className="mt-1 text-2xl font-bold text-sea-900">{money(value)}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-3 text-xs text-slate-600">{tr.tallyNote}</p>
              <p className="mt-1 text-xs text-slate-500">{format(tr.calculated, { time: formatDate(tally.calculated_at, locale) })}</p>
            </>
          )}
        </section>
      )}

      <DonationAccount locale={locale} t={t} />

      {past.length > 0 && (
        <section className="rounded-xl bg-white p-6 shadow-sm">
          <h2 className="text-xl font-bold text-sea-900">{tr.pastTitle}</h2>
          <ul className="mt-2 space-y-1">
            {past.map((c) => (
              <li key={c.year}><span className="font-semibold">{c.year}</span>: {name(c)}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
