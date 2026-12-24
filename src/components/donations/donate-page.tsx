"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import { useSiteState } from "@/components/site-state";
import { formatPence } from "@/lib/business/model";
import { afterFee, charityName, poundsToPence, type DonationPage } from "@/lib/donations";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

/** The Charity Commission's register covers England and Wales, whose numbers have no letters. */
const register = "https://register-of-charities.charitycommission.gov.uk/";

export function DonatePage({ locale, t }: { locale: Locale; t: Dictionary }) {
  const { donations: page, status } = useSiteState();
  const d = t.donations;
  const [back, setBack] = useState<string | null>(null);
  useEffect(() => setBack(new URLSearchParams(window.location.search).get("donation")), []);

  return (
    <div className="space-y-6">
      {back === "thanks" && (
        <section role="status" className="rounded-3xl bg-mint-100 p-6 sm:p-8">
          <h2 className="text-3xl text-sea-900">{d.thanksTitle}</h2>
          <p className="mt-2 text-lg text-slate-800">{d.thanksBody}</p>
          <Link href={href(locale, "transparency")} className="mt-3 inline-block font-semibold text-teal-700 underline">{d.accountLink}</Link>
        </section>
      )}
      {back === "cancelled" && <Notice tone="info">{d.cancelled}</Notice>}
      {!page ? (
        status === "loading" ? <p className="text-slate-600">{d.loading}</p> : <Notice tone="info">{d.unavailable}</Notice>
      ) : page.charity ? (
        <Open page={page} charity={page.charity} locale={locale} t={t} />
      ) : (
        <section className="rounded-3xl bg-white p-6 shadow-sm sm:p-8">
          <h2 className="text-2xl text-sea-900">{d.closedTitle}</h2>
          <p className="mt-2 text-slate-800">{d.closedBody}</p>
          <Link href={href(locale, "transparency")} className="mt-3 inline-block font-semibold text-teal-700 underline">{t.business.transparency.title}</Link>
        </section>
      )}
    </div>
  );
}

function Open({ page, charity, locale, t }: { page: DonationPage; charity: NonNullable<DonationPage["charity"]>; locale: Locale; t: Dictionary }) {
  const d = t.donations;
  const offered = page.suggested_pence.filter((p) => p >= page.min_pence && p <= page.max_pence);
  const [choice, setChoice] = useState<number | "other">(offered[1] ?? offered[0] ?? "other");
  const [other, setOther] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const money = (p: number) => formatPence(p, locale);
  const typed = choice === "other" ? poundsToPence(other) : choice;
  const amount = typed !== null && typed >= page.min_pence && typed <= page.max_pence ? typed : null;
  const about = locale === "cy" ? charity.description_cy : charity.description_en;
  const range = format(d.range, { min: money(page.min_pence), max: money(page.max_pence) });

  // The browser can bring this page back exactly as it was left when someone returns from Stripe.
  useEffect(() => {
    const restored = (e: PageTransitionEvent) => e.persisted && setBusy(false);
    window.addEventListener("pageshow", restored);
    return () => window.removeEventListener("pageshow", restored);
  }, []);

  async function give(e: React.FormEvent) {
    e.preventDefault();
    if (!amount) return setError(range);
    setBusy(true);
    setError(null);
    const { data, error: failed } = await getSupabase()!.functions.invoke("donation-checkout", { body: { amountPence: amount, locale } });
    const url = String(data?.url ?? "");
    if (!failed && url.startsWith("https://checkout.stripe.com/")) return window.location.assign(url);
    const body = await (failed as { context?: Response } | null)?.context?.json?.().catch(() => null);
    const code = body?.error as string | undefined;
    setError(code === "amount" ? range : code === "closed" || code === "rate_limited" ? d.errors[code] : d.errors.failed);
    setBusy(false);
  }

  const option = "flex min-h-14 cursor-pointer items-center justify-center rounded-2xl border-2 px-3 text-lg font-bold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-teal-600";
  const picked = (on: boolean) => (on ? "border-teal-600 bg-mint-100 text-sea-900" : "border-slate-200 bg-white text-slate-800 hover:border-teal-600");

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <form onSubmit={give} noValidate className="rounded-3xl bg-white p-6 shadow-sm sm:p-8">
        {page.environment === "demo" && <p className="mb-4 rounded-md bg-amber-50 p-3 text-sm text-amber-950">{d.testMode}</p>}
        <fieldset>
          <legend className="font-display text-2xl font-semibold text-sea-900">{d.choose}</legend>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {offered.map((p) => (
              <label key={p} className={`${option} ${picked(choice === p)}`}>
                <input type="radio" name="amount" className="sr-only" checked={choice === p} onChange={() => { setChoice(p); setError(null); }} />
                {money(p)}
              </label>
            ))}
            <label className={`${option} ${picked(choice === "other")}`}>
              <input type="radio" name="amount" className="sr-only" checked={choice === "other"} onChange={() => { setChoice("other"); setError(null); }} />
              {d.other}
            </label>
          </div>
        </fieldset>
        {choice === "other" && (
          <label className="mt-4 block max-w-xs font-medium">
            {d.otherLabel}
            <input inputMode="decimal" autoComplete="off" value={other} onChange={(e) => { setOther(e.target.value); setError(null); }}
              aria-describedby="donation-range" className={`${inputClass} text-lg`} />
            <span id="donation-range" className="mt-1 block text-sm font-normal text-slate-600">{range}</span>
          </label>
        )}
        {amount && <p className="mt-4 text-slate-800">{format(d.reaches, { net: money(afterFee(amount, page)), amount: money(amount) })}</p>}
        {error && <Notice tone="error">{error}</Notice>}
        <button type="submit" disabled={busy} className="mt-5 w-full rounded-full bg-sun-400 px-8 py-3.5 text-xl font-bold text-sea-900 shadow hover:bg-sun-300 disabled:opacity-60 sm:w-auto">
          {busy ? d.opening : amount ? format(d.give, { amount: money(amount) }) : d.giveEmpty}
        </button>
        <p className="mt-3 text-sm text-slate-600">{d.secure}</p>
      </form>

      <section aria-labelledby="donation-charity" className="rounded-3xl bg-sea-900 p-6 text-white sm:p-8 lg:row-span-2">
        <p className="font-semibold text-sun-300">{format(d.charityFor, { year: charity.year })}</p>
        <h2 id="donation-charity" className="mt-1 break-words text-3xl text-white">{charityName(charity, locale)}</h2>
        {about && <p className="mt-3 whitespace-pre-line">{about}</p>}
        <p className="mt-3 text-sm">{format(d.number, { number: charity.registered_number })}</p>
        <ul className="mt-3 space-y-2">
          {charity.website && <li><a href={charity.website} target="_blank" rel="noopener noreferrer" className="font-semibold underline">{d.website}</a></li>}
          {/^[\d -]+$/.test(charity.registered_number) && <li><a href={register} target="_blank" rel="noopener noreferrer" className="font-semibold underline">{d.register}</a></li>}
        </ul>
      </section>

      <section aria-labelledby="donation-how" className="rounded-3xl bg-white p-6 shadow-sm sm:p-8">
        <h2 id="donation-how" className="text-2xl text-sea-900">{d.howTitle}</h2>
        <ul className="mt-3 list-disc space-y-2 pl-6 text-slate-800">{Object.values(d.how).map((x) => <li key={x}>{x}</li>)}</ul>
        <Link href={href(locale, "transparency")} className="mt-3 inline-block font-semibold text-teal-700 underline">{d.accountLink}</Link>
        <h3 className="mt-6 text-xl text-sea-900">{d.giftAidTitle}</h3>
        <p className="mt-1 text-slate-800">{d.giftAid}</p>
      </section>
    </div>
  );
}
