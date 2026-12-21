"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Notice } from "@/components/auth/field";
import { businessHref } from "@/components/business/shared";
import { PassCard } from "@/components/pass/pass-card";
import { usePassCatalogue } from "@/components/pass/use-catalogue";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { formatPrice, localName, type PassOfferRow } from "@/lib/pass";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

export const pillPrimary = "inline-flex items-center justify-center rounded-full bg-sun-400 px-6 py-3 font-display text-lg font-semibold text-sea-900 shadow-sm hover:bg-sun-300 focus-visible:outline-offset-2";

/** Public Puffin Card page: what it covers and costs, the designs, and where it can be used. */
export function PassLanding({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const catalogue = usePassCatalogue(supabase);
  const [offers, setOffers] = useState<PassOfferRow[] | null>(null);
  const p = t.pass.landing;

  useEffect(() => {
    if (!supabase) return;
    supabase.rpc("pass_offers_list").then(({ data }) => setOffers((data ?? []) as PassOfferRow[]));
  }, [supabase]);

  if (catalogue === "error") return <Notice tone="info">{t.market.unavailable}</Notice>;
  if (!catalogue) return <p className="text-slate-600">{t.admin.common.loading}</p>;

  return (
    <div className="space-y-14">
      <section aria-labelledby="pass-how" className="grid gap-8 lg:grid-cols-[1fr_minmax(0,26rem)] lg:items-center">
        <div>
          <h2 id="pass-how" className="text-2xl font-bold text-sea-900">{p.howTitle}</h2>
          <ol className="mt-4 space-y-3 text-lg text-slate-700">
            {[p.how1, format(p.how2, { months: catalogue.valid_months }), p.how3].map((step, i) => (
              <li key={i} className="flex gap-3">
                <span aria-hidden="true" className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-mint-100 font-display font-semibold text-teal-700">{i + 1}</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
          <p className="mt-4 text-slate-600">{p.charity}</p>
          <div className="mt-6"><OrderCta locale={locale} t={t} mode={catalogue.ordering} /></div>
        </div>
        <PassCard design="puffin_island" name={t.pass.sampleName} detail={format(t.pass.validTo, { date: "…" })} chip={t.pass.sampleChip}
          label={format(t.pass.cardLabel, { design: localName({ name_en: "Puffin Island", name_cy: "Ynys Seiriol" }, locale), name: t.pass.sampleName })}
          className="w-full drop-shadow-xl" />
      </section>

      <section aria-labelledby="pass-options">
        <h2 id="pass-options" className="text-2xl font-bold text-sea-900">{p.optionsTitle}</h2>
        <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {catalogue.options.map((o) => (
            <li key={o.code} className={`rounded-2xl bg-white p-5 shadow-sm ring-1 ${o.categories.length > 1 ? "ring-2 ring-sun-400" : "ring-slate-200"}`} data-pass-option={o.code}>
              <h3 className="text-xl font-semibold text-sea-900">{localName(o, locale)}</h3>
              <p className="mt-1 font-display text-2xl font-semibold text-teal-700">
                {o.amount_pence === null ? <span className="text-base text-slate-600">{p.priceTbc}</span> : format(p.perYear, { price: formatPrice(o.amount_pence, locale) })}
              </p>
              <p className="mt-2 text-sm text-slate-700">{locale === "cy" ? o.description_cy : o.description_en}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="pass-designs">
        <h2 id="pass-designs" className="text-2xl font-bold text-sea-900">{p.designsTitle}</h2>
        <p className="mt-1 text-slate-700">{p.designsIntro}</p>
        <ul className="mt-4 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {catalogue.designs.map((d) => (
            <li key={d.code}>
              <PassCard design={d.code} name={t.pass.sampleName} detail={format(t.pass.validTo, { date: "…" })} chip={t.pass.sampleChip}
                label={format(t.pass.cardLabel, { design: localName(d, locale), name: t.pass.sampleName })} className="w-full drop-shadow-md" />
              <p className="mt-2 font-display text-lg font-semibold text-sea-900">{localName(d, locale)}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="pass-offers">
        <h2 id="pass-offers" className="text-2xl font-bold text-sea-900">{p.offersTitle}</h2>
        <div className="mt-4 grid gap-6 lg:grid-cols-3">
          {catalogue.categories.map((c) => {
            const list = (offers ?? []).filter((o) => o.category === c.code);
            return (
              <div key={c.code} className="rounded-2xl bg-white p-5 shadow-sm">
                <h3 className="text-xl font-semibold text-sea-900">{localName(c, locale)}</h3>
                {offers === null ? <p className="mt-2 text-slate-600">{t.admin.common.loading}</p>
                  : list.length === 0 ? <p className="mt-2 text-slate-600">{p.offersNone}</p> : (
                    <ul className="mt-3 space-y-3">
                      {list.map((o) => (
                        <li key={o.id} className="rounded-xl bg-sea-50 p-3">
                          <p className="font-semibold text-sea-900">{o.title}</p>
                          {o.details && <p className="text-sm text-slate-700">{o.details}</p>}
                          <p className="mt-1 text-sm">
                            {o.slug ? <Link className="font-semibold text-teal-700 underline" href={businessHref(locale, o.slug)}>{o.business}</Link> : o.business}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
              </div>
            );
          })}
        </div>
        <p className="mt-4 text-slate-700">
          <Link className="font-semibold text-teal-700 underline" href={href(locale, "account/business")}>{p.offersBusinessCta}</Link>
        </p>
      </section>
    </div>
  );
}

function OrderCta({ locale, t, mode }: { locale: Locale; t: Dictionary; mode: string }) {
  const p = t.pass.landing;
  if (mode === "closed") {
    return (
      <div className="space-y-3">
        <p className="text-slate-700">{p.closed}</p>
        <Link className={pillPrimary} href={href(locale, "register-interest")}>{t.home.registerInterestCta}</Link>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <Link className={pillPrimary} href={href(locale, "account/puffin-card/order")} data-pass-order-link>{p.order}</Link>
      {mode === "demo" && <p className="text-sm text-slate-600">{p.demoNote}</p>}
    </div>
  );
}
