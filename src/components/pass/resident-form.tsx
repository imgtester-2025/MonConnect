"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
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
import { formatPrice, isCardName, isResidentPostcode, isUkPostcode, localName, residentFee } from "@/lib/pass";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

/** Apply for the resident card. Nothing is paid here: a fee, if there is one, comes after the address check. */
export function ResidentForm({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const router = useRouter();
  const uid = useMemberId(supabase);
  const catalogue = usePassCatalogue(supabase);
  const { puffinCard, puffinSoon } = useSiteState();
  const r = t.pass.resident;
  const o = t.pass.order;
  const [design, setDesign] = useState("");
  const [name, setName] = useState("");
  const [address, setAddress] = useState(emptyAddress);
  const [plastic, setPlastic] = useState(false);
  const [noPhone, setNoPhone] = useState(false);
  const [proof, setProof] = useState<"letter" | "in_person">("letter");
  const [declared, setDeclared] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!catalogue || catalogue === "error") return;
    setDesign((cur) => cur || catalogue.designs[0]?.code || "");
    if (!catalogue.resident.letter) setProof("in_person");
  }, [catalogue]);

  if (!supabase || catalogue === "error") return <Notice tone="info">{t.market.unavailable}</Notice>;
  if (!puffinCard) return <Notice tone="info">{puffinSoon ? t.pass.soon.notice : t.pass.off.body}</Notice>;
  if (uid === undefined || !catalogue) return <p className="mt-4 text-slate-600">{t.admin.common.loading}</p>;
  if (uid === null) {
    return (
      <p className="mt-4 text-slate-700">{r.signIn}{" "}
        <Link className="font-semibold text-teal-700 underline" href={href(locale, "account/sign-in")}>{t.nav.signIn}</Link>
      </p>
    );
  }
  const card = catalogue.resident;
  if (card.state !== "open") return <Notice tone="info">{r.closed}</Notice>;

  const place = locale === "cy" ? card.place_cy : card.place_en;
  const fee = residentFee(card, plastic, noPhone);
  const payable = fee === 0 || catalogue.payments;
  const postcodeOk = isResidentPostcode(address.postcode, card.postcodes);
  const outside = isUkPostcode(address.postcode) && !postcodeOk;
  const chosenDesign = catalogue.designs.find((d) => d.code === design);
  const ready = !!chosenDesign && isCardName(name) && isAddressFilled(address) && postcodeOk && declared && payable;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase || !ready) return;
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.rpc("resident_apply", {
      p_name: name, p_design: design, p_line1: address.line1, p_line2: address.line2, p_town: address.town, p_postcode: address.postcode,
      p_proof: proof, p_plastic: plastic, p_no_smartphone: noPhone, p_declared: declared,
    });
    if (err) {
      setBusy(false);
      return setError(format(o.failed, { message: errorText(err) }));
    }
    router.push(href(locale, "account/puffin-card"));
  }

  const choice = (on: boolean) => `flex cursor-pointer gap-3 rounded-2xl border-2 p-4 ${on ? "border-teal-600 bg-mint-100" : "border-slate-200 bg-white"}`;
  const radio = "mt-1 h-5 w-5 flex-none accent-teal-600";

  return (
    <form onSubmit={submit} className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_24rem]" data-resident-form>
      <div className="space-y-8">
        <fieldset className="space-y-3">
          <legend className="text-xl font-semibold text-sea-900">{o.detailsLegend}</legend>
          <label className="block text-sm font-medium">{o.nameOnCard}
            <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={26} autoComplete="name" required aria-describedby="rc-name-hint" />
            <span id="rc-name-hint" className="mt-0.5 block text-xs text-slate-500">{r.nameHint}</span>
          </label>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-xl font-semibold text-sea-900">{r.addressLegend}</legend>
          <AddressInputs value={address} onChange={setAddress} t={t} />
          {outside && <p role="alert" className="text-sm text-alert-700">{format(r.outside, { areas: card.postcodes.join(", ") })}</p>}
          <p className="text-sm text-slate-600">{r.addressNote}</p>
        </fieldset>

        <fieldset>
          <legend className="text-xl font-semibold text-sea-900">{r.proofLegend}</legend>
          <div className="mt-3 grid gap-3">
            {card.letter && (
              <label className={choice(proof === "letter")}>
                <input type="radio" name="proof" checked={proof === "letter"} onChange={() => setProof("letter")} className={radio} />
                <span><span className="block font-semibold text-sea-900">{r.proofLetter}</span><span className="block text-sm text-slate-700">{r.proofLetterHint}</span></span>
              </label>
            )}
            {place && (
              <label className={choice(proof === "in_person")}>
                <input type="radio" name="proof" checked={proof === "in_person"} onChange={() => setProof("in_person")} className={radio} />
                <span>
                  <span className="block font-semibold text-sea-900">{r.proofPerson}</span>
                  <span className="block text-sm text-slate-700">{r.proofPersonHint}</span>
                  <span className="mt-1 block text-sm font-semibold text-slate-800">{place}</span>
                </span>
              </label>
            )}
          </div>
        </fieldset>

        <fieldset>
          <legend className="text-xl font-semibold text-sea-900">{r.typeLegend}</legend>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className={choice(!plastic)}>
              <input type="radio" name="plastic" checked={!plastic} onChange={() => setPlastic(false)} className={radio} />
              <span><span className="block font-semibold text-sea-900">{r.digital}</span><span className="block text-sm text-slate-700">{r.digitalHint}</span></span>
            </label>
            <label className={choice(plastic)}>
              <input type="radio" name="plastic" checked={plastic} onChange={() => setPlastic(true)} className={radio} />
              <span>
                <span className="block font-semibold text-sea-900">{r.plastic}</span>
                <span className="block text-sm text-slate-700">
                  {card.plastic_fee_pence > 0 ? format(r.plasticFee, { price: formatPrice(card.plastic_fee_pence, locale) }) : r.plasticHint}
                </span>
              </span>
            </label>
          </div>
          {plastic && (
            <label className="mt-3 flex items-start gap-3 text-sm font-medium">
              <input type="checkbox" checked={noPhone} onChange={(e) => setNoPhone(e.target.checked)} className="mt-0.5 h-5 w-5 flex-none accent-teal-600" />{r.noSmartphone}
            </label>
          )}
        </fieldset>

        <DesignPicker designs={catalogue.designs} value={design} onChange={setDesign} locale={locale} t={t} />

        <label className="flex items-start gap-3 rounded-2xl bg-white p-4 font-medium text-slate-800 ring-1 ring-slate-200">
          <input type="checkbox" checked={declared} onChange={(e) => setDeclared(e.target.checked)} required className="mt-0.5 h-5 w-5 flex-none accent-teal-600" />{r.declare}
        </label>
      </div>

      <aside className="lg:sticky lg:top-4 lg:self-start">
        <div className="rounded-2xl bg-white p-5 shadow-md">
          <h2 className="text-lg font-semibold text-sea-900">{o.preview}</h2>
          <PassCard resident design={design} name={name.trim() || t.pass.sampleName} detail={format(t.pass.validTo, { date: "…" })} chip={t.pass.sampleChip}
            label={format(t.pass.cardLabel, { design: chosenDesign ? localName(chosenDesign, locale) : "", name: name || t.pass.sampleName })}
            className="mt-3 w-full drop-shadow-lg" />
          <p className="mt-4 font-display text-xl font-semibold text-sea-900" data-resident-fee={fee}>
            {fee === 0 ? r.totalFree : format(o.total, { price: formatPrice(fee, locale) })}
          </p>
          <p className="mt-2 text-sm text-slate-600">{fee === 0 ? r.freeNote : r.feeNote}</p>
          {!payable && <p role="alert" className="mt-2 text-sm text-alert-700">{o.billingOff}</p>}
          <button type="submit" disabled={!ready || busy} className={`${pillPrimary} mt-4 w-full disabled:opacity-50`}>{busy ? r.applying : r.apply}</button>
          {error && <p role="alert" className="mt-3 rounded-md bg-alert-100 p-2 text-sm text-alert-700">{error}</p>}
        </div>
      </aside>
    </form>
  );
}
