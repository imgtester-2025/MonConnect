"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Notice } from "@/components/auth/field";
import { businessHref } from "@/components/business/shared";
import { PassCard } from "@/components/pass/pass-card";
import { usePassCatalogue } from "@/components/pass/use-catalogue";
import { CharityOnly } from "@/components/site-state";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { formatPrice, localName, type PassCatalogue, type PassOfferRow } from "@/lib/pass";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

export const pillPrimary = "inline-flex items-center justify-center rounded-full bg-sun-400 px-6 py-3 font-display text-lg font-semibold text-sea-900 shadow-sm hover:bg-sun-300 focus-visible:outline-offset-2";

/** Public Puffin Card page: the resident and visitor cards, the designs, and where it can be used. */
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
      <CardChoice locale={locale} t={t} catalogue={catalogue} />

      <section aria-labelledby="pass-how" className="grid gap-8 lg:grid-cols-[1fr_minmax(0,26rem)] lg:items-center">
        <div>
          <h2 id="pass-how" className="text-2xl font-bold text-sea-900">{p.residentHowTitle}</h2>
          <Steps steps={[p.residentHow1, p.residentHow2, format(p.residentHow3, { months: catalogue.valid_months })]} />
          <CharityOnly><p className="mt-4 text-slate-600">{p.charity}</p></CharityOnly>
        </div>
        <PassCard resident design="puffin_island" name={t.pass.sampleName} detail={format(t.pass.validTo, { date: "…" })} chip={t.pass.sampleChip}
          label={format(t.pass.cardLabel, { design: localName({ name_en: "Puffin Island", name_cy: "Ynys Seiriol" }, locale), name: t.pass.sampleName })}
          className="w-full drop-shadow-xl" />
      </section>

      {catalogue.visitor && (
        <section aria-labelledby="pass-options">
          <h2 id="pass-options" className="text-2xl font-bold text-sea-900">{p.visitorHowTitle}</h2>
          <Steps steps={[p.how1, format(p.how2, { months: catalogue.valid_months }), p.how3]} />
          <h3 className="mt-8 text-xl font-semibold text-sea-900">{p.optionsTitle}</h3>
          <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {catalogue.options.map((o) => (
              <li key={o.code} className={`rounded-2xl bg-white p-5 shadow-sm ring-1 ${o.categories.length > 1 ? "ring-2 ring-sun-400" : "ring-slate-200"}`} data-pass-option={o.code}>
                <h4 className="text-xl font-semibold text-sea-900">{localName(o, locale)}</h4>
                <p className="mt-1 font-display text-2xl font-semibold text-teal-700">
                  {o.amount_pence === null ? <span className="text-base text-slate-600">{p.priceTbc}</span> : format(p.perYear, { price: formatPrice(o.amount_pence, locale) })}
                </p>
                <p className="mt-2 text-sm text-slate-700">{locale === "cy" ? o.description_cy : o.description_en}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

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

function Steps({ steps }: { steps: string[] }) {
  return (
    <ol className="mt-4 space-y-3 text-lg text-slate-700">
      {steps.map((step, i) => (
        <li key={i} className="flex gap-3">
          <span aria-hidden="true" className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-mint-100 font-display font-semibold text-teal-700">{i + 1}</span>
          <span>{step}</span>
        </li>
      ))}
    </ol>
  );
}

/** The two kinds of card side by side: residents first, then the paid card if it is offered. */
function CardChoice({ locale, t, catalogue }: { locale: Locale; t: Dictionary; catalogue: PassCatalogue }) {
  const p = t.pass.landing;
  const { resident } = catalogue;
  const prices = catalogue.options.map((o) => o.amount_pence).filter((x): x is number => x !== null);
  const open = resident.state === "open";
  const buying = catalogue.ordering === "checkout" && prices.length > 0;
  const price = "mt-1 font-display text-3xl font-semibold text-teal-700";
  return (
    <section aria-labelledby="pass-choice">
      <h2 id="pass-choice" className="text-2xl font-bold text-sea-900">{catalogue.visitor ? p.choiceTitle : p.residentTitle}</h2>
      <div className={`mt-4 grid gap-6 ${catalogue.visitor ? "md:grid-cols-2" : ""}`}>
        <div className="flex flex-col rounded-3xl bg-white p-6 shadow-md ring-2 ring-sun-400" data-card-kind="resident" data-card-open={open}>
          {catalogue.visitor && <h3 className="text-xl font-semibold text-sea-900">{p.residentTitle}</h3>}
          <p className={price}>{resident.fee_pence === 0 ? p.free : format(p.perYear, { price: formatPrice(resident.fee_pence, locale) })}</p>
          <p className="mt-2 text-slate-700">{p.residentBody}</p>
          <p className="mt-2 text-sm text-slate-600">
            {resident.plastic_fee_pence === 0 ? p.residentPlastic : format(p.residentPlasticFee, { price: formatPrice(resident.plastic_fee_pence, locale) })}
          </p>
          <div className="mt-auto pt-5">
            {open ? <Link className={pillPrimary} href={href(locale, "account/puffin-card/resident")} data-resident-apply-link>{p.residentCta}</Link>
              : <p className="font-semibold text-slate-700">{p.residentClosed}</p>}
          </div>
        </div>
        {catalogue.visitor && (
          <div className="flex flex-col rounded-3xl bg-white p-6 shadow-md ring-1 ring-slate-200" data-card-kind="visitor" data-card-open={buying}>
            <h3 className="text-xl font-semibold text-sea-900">{p.visitorTitle}</h3>
            <p className={price}>{prices.length === 0 ? p.priceTbc : format(p.from, { price: formatPrice(Math.min(...prices), locale) })}</p>
            <p className="mt-2 text-slate-700">{p.visitorBody}</p>
            <div className="mt-auto pt-5">
              {buying ? <Link className={pillPrimary} href={href(locale, "account/puffin-card/order")} data-pass-order-link>{p.order}</Link>
                : <p className="font-semibold text-slate-700">{p.closed}</p>}
            </div>
          </div>
        )}
      </div>
      {!open && !buying && (
        <p className="mt-5"><Link className={pillPrimary} href={href(locale, "register-interest")}>{t.home.registerInterestCta}</Link></p>
      )}
    </section>
  );
}
