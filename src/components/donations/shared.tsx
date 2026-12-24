"use client";

import Link from "next/link";
import { useSiteState } from "@/components/site-state";
import { formatPence } from "@/lib/business/model";
import { charityName } from "@/lib/donations";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";

const button = "inline-block rounded-full bg-sun-400 px-6 py-3 text-lg font-bold text-sea-900 shadow hover:bg-sun-300";

/** Shows its children only while donations are open. */
export function DonationsOnly({ children }: { children: React.ReactNode }) {
  return useSiteState().donations?.charity ? <>{children}</> : null;
}

/** The home page's invitation to give, while donations are open. */
export function DonationBand({ locale, t }: { locale: Locale; t: Dictionary }) {
  const charity = useSiteState().donations?.charity;
  if (!charity) return null;
  return (
    <section aria-labelledby="donate-heading" data-donation-band className="flex flex-wrap items-center gap-x-8 gap-y-5 rounded-3xl bg-sea-900 p-6 text-white shadow-sm sm:p-10">
      <div className="min-w-0 flex-1 basis-72">
        <h2 id="donate-heading" className="break-words text-3xl text-white sm:text-4xl">{format(t.donations.band.title, { name: charityName(charity, locale) })}</h2>
        <p className="mt-2 text-lg">{format(t.donations.band.body, { year: charity.year })}</p>
      </div>
      <Link href={href(locale, "donate")} className={button}>{t.donations.nav}</Link>
    </section>
  );
}

/** What visitors have given each year. Hidden until donations have opened for the first time. */
export function DonationAccount({ locale, t }: { locale: Locale; t: Dictionary }) {
  const page = useSiteState().donations;
  const a = t.donations.account;
  if (!page || (!page.charity && page.years.length === 0)) return null;
  const money = (p: number) => formatPence(p, locale);
  return (
    <section className="rounded-xl bg-white p-6 shadow-sm" aria-labelledby="donations-heading">
      <h2 id="donations-heading" className="text-xl font-bold text-sea-900">{a.title}</h2>
      <p className="mt-2 text-slate-800">{a.intro}</p>
      {page.years.length === 0 && <p className="mt-3 font-semibold text-slate-800">{a.none}</p>}
      {page.years.map((y) => (
        <div key={y.year} className="mt-5">
          <h3 className="text-lg font-semibold text-sea-900">{format(a.year, { year: y.year, name: charityName(y, locale) })}</h3>
          <dl className="mt-2 divide-y divide-slate-200 border-y border-slate-200">
            {([
              [a.donations, y.donations.toLocaleString("en-GB")], [a.given, money(y.given_pence)],
              ...(y.refunded_pence > 0 ? [[a.refunded, `−${money(y.refunded_pence)}`]] : []),
              [a.fees, `−${money(y.fee_pence)}`], [a.charity, money(y.charity_pence)],
            ] as [string, string][]).map(([label, value]) => (
              <div key={label} className={`flex justify-between gap-4 py-2 ${label === a.charity ? "text-lg font-bold text-sea-900" : ""}`}>
                <dt>{label}</dt><dd className="tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
      {page.charity && <Link href={href(locale, "donate")} className={`${button} mt-5`}>{t.donations.nav}</Link>}
    </section>
  );
}
