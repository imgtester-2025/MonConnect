"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import { useMemberId } from "@/components/marketplace/shared";
import { AddressInputs, DesignPicker, emptyAddress, isAddressFilled } from "@/components/pass/fields";
import { pillPrimary } from "@/components/pass/landing";
import { PassCard } from "@/components/pass/pass-card";
import { usePassCatalogue } from "@/components/pass/use-catalogue";
import { useSiteState } from "@/components/site-state";
import { errorText } from "@/lib/admin/access";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { formatPrice, isCardName, isUkPostcode, localName, monthYear } from "@/lib/pass";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

/** Choose what the card covers and its design, enter the name and address, then pay. */
export function PassOrderForm({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const uid = useMemberId(supabase);
  const catalogue = usePassCatalogue(supabase);
  const o = t.pass.order;
  const { puffinCard, puffinSoon } = useSiteState();
  const [option, setOption] = useState("");
  const [design, setDesign] = useState("");
  const [name, setName] = useState("");
  const [address, setAddress] = useState(emptyAddress);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!catalogue || catalogue === "error") return;
    const wanted = new URLSearchParams(window.location.search).get("option");
    setOption((cur) => cur || catalogue.options.find((x) => x.code === wanted)?.code || catalogue.options[catalogue.options.length - 1]?.code || "");
    setDesign((cur) => cur || catalogue.designs[0]?.code || "");
  }, [catalogue]);

  if (!supabase || catalogue === "error") return <Notice tone="info">{t.market.unavailable}</Notice>;
  if (!puffinCard) return <Notice tone="info">{puffinSoon ? t.pass.soon.notice : t.pass.off.body}</Notice>;
  if (uid === undefined || !catalogue) return <p className="mt-4 text-slate-600">{t.admin.common.loading}</p>;
  if (uid === null) {
    return (
      <p className="mt-4 text-slate-700">{o.signIn}{" "}
        <Link className="font-semibold text-teal-700 underline" href={href(locale, "account/sign-in")}>{t.nav.signIn}</Link>
      </p>
    );
  }
  if (catalogue.ordering === "closed") return <Notice tone="info">{t.pass.landing.closed}</Notice>;

  const chosen = catalogue.options.find((x) => x.code === option);
  const chosenDesign = catalogue.designs.find((d) => d.code === design);
  const priced = (chosen?.amount_pence ?? null) !== null;
  const until = new Date();
  until.setUTCMonth(until.getUTCMonth() + catalogue.valid_months);
  const validText = format(t.pass.validTo, { date: monthYear(until.toISOString().slice(0, 10), locale) });
  const ready = !!chosen && !!chosenDesign && priced && isCardName(name) && isAddressFilled(address) && isUkPostcode(address.postcode);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase || !ready) return;
    setBusy(true);
    setError(null);
    const { data: orderId, error: err } = await supabase.rpc("pass_create_order", {
      p_option: option, p_design: design, p_name: name, p_line1: address.line1, p_line2: address.line2, p_town: address.town, p_postcode: address.postcode,
    });
    if (err || !orderId) {
      setBusy(false);
      return setError(format(o.failed, { message: errorText(err) }));
    }
    const { data, error: payErr } = await supabase.functions.invoke("pass-checkout", { body: { orderId, locale } });
    if (payErr || !String(data?.url ?? "").startsWith("https://checkout.stripe.com/")) {
      setBusy(false);
      return setError(format(o.failed, { message: data?.error === "billing_disabled" ? o.billingOff : errorText(payErr) }));
    }
    window.location.assign(data.url as string);
  }

  return (
    <form onSubmit={submit} className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="space-y-8">
        <fieldset>
          <legend className="text-xl font-semibold text-sea-900">{o.optionLegend}</legend>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {catalogue.options.map((x) => (
              <label key={x.code} className={`flex cursor-pointer gap-3 rounded-2xl border-2 bg-white p-4 ${option === x.code ? "border-teal-600 bg-mint-100" : "border-slate-200"}`}>
                <input type="radio" name="option" value={x.code} checked={option === x.code} onChange={() => setOption(x.code)} className="mt-1 h-5 w-5 accent-teal-600" />
                <span>
                  <span className="block font-semibold text-sea-900">{localName(x, locale)}</span>
                  <span className="block text-sm text-slate-700">
                    {x.amount_pence === null ? t.pass.landing.priceTbc : format(t.pass.landing.perYear, { price: formatPrice(x.amount_pence, locale) })}
                  </span>
                </span>
              </label>
            ))}
          </div>
          {!priced && <p className="mt-2 text-sm text-alert-700">{o.noPrice}</p>}
        </fieldset>

        <DesignPicker designs={catalogue.designs} value={design} onChange={setDesign} locale={locale} t={t} />

        <fieldset className="space-y-3">
          <legend className="text-xl font-semibold text-sea-900">{o.detailsLegend}</legend>
          <label className="block text-sm font-medium">{o.nameOnCard}
            <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={26} autoComplete="name" required aria-describedby="pp-name-hint" />
            <span id="pp-name-hint" className="mt-0.5 block text-xs text-slate-500">{o.nameHint}</span>
          </label>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-xl font-semibold text-sea-900">{o.addressLegend}</legend>
          <AddressInputs value={address} onChange={setAddress} t={t} />
          <p className="text-sm text-slate-600">{o.addressNote}</p>
        </fieldset>
      </div>

      <aside className="lg:sticky lg:top-4 lg:self-start">
        <div className="rounded-2xl bg-white p-5 shadow-md">
          <h2 className="text-lg font-semibold text-sea-900">{o.preview}</h2>
          <PassCard design={design} name={name.trim() || t.pass.sampleName} detail={validText} chip={t.pass.sampleChip}
            label={format(t.pass.cardLabel, { design: chosenDesign ? localName(chosenDesign, locale) : "", name: name || t.pass.sampleName })}
            className="mt-3 w-full drop-shadow-lg" />
          {chosen && chosen.amount_pence !== null && (
            <p className="mt-4 font-display text-xl font-semibold text-sea-900">{format(o.total, { price: formatPrice(chosen.amount_pence, locale) })}</p>
          )}
          <p className="mt-2 text-sm text-slate-600">{o.cancelNote}</p>
          <button type="submit" disabled={!ready || busy} className={`${pillPrimary} mt-4 w-full disabled:opacity-50`}>
            {busy ? o.paying : o.pay}
          </button>
          {error && <p role="alert" className="mt-3 rounded-md bg-alert-100 p-2 text-sm text-alert-700">{error}</p>}
        </div>
      </aside>
    </form>
  );
}
