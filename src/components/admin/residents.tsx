"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { buttonPrimary, buttonSecondary, card, formatDate, ReasonField, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { AddressInputs, emptyAddress, isAddressFilled } from "@/components/pass/fields";
import { isValidReason } from "@/lib/admin/access";
import { format, getDictionary } from "@/lib/i18n";
import { formatPrice, isCardName, isResidentPostcode, localName, longDate, poundsToPence, type PassCatalogue } from "@/lib/pass";
import { publicEnv } from "@/lib/env";

interface DesignRow { code: string; name_en: string; name_cy: string; active: boolean }
type Status = "awaiting_proof" | "approved" | "declined";
interface ApplicationRow {
  id: string; status: Status; proof: "letter" | "in_person"; name_on_card: string; address_line1: string | null; address_line2: string | null;
  town: string | null; postcode: string | null; plastic: boolean; no_smartphone: boolean; amount_pence: number; letter_sent_at: string | null;
  decision_note: string | null; created_at: string; member: string | null; order_status: string | null; card_number: string | null; same_postcode: number;
}
interface Letter { id: string; name: string; address_line1: string; address_line2: string | null; town: string; postcode: string; code: string; expires: string }
interface Stats { residents: number; plastic: number; waiting: number; letters_to_send: number; businesses: number; offers: number }

/** Admin: the resident card's settings, address checks, letters and cards for people without an account. */
export function AdminResidents({ designs, onCardsChanged }: { designs: DesignRow[]; onCardsChanged: () => void }) {
  const { supabase, t } = useAdmin();
  const a = t.pass.admin.residents;
  const [catalogue, setCatalogue] = useState<PassCatalogue | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [letters, setLetters] = useState<Letter[] | null>(null);
  const [version, setVersion] = useState(0);

  const load = useCallback(async () => {
    const [c, s] = await Promise.all([supabase.rpc("pass_catalogue"), supabase.rpc("admin_resident_stats")]);
    setCatalogue((c.data ?? null) as PassCatalogue | null);
    setStats((s.data ?? null) as Stats | null);
    setVersion((v) => v + 1);
  }, [supabase]);
  useEffect(() => {
    void load();
  }, [load]);

  function changed() {
    void load();
    onCardsChanged();
  }

  if (letters) return <LetterSheet letters={letters} onClose={() => { setLetters(null); void load(); }} />;
  if (!catalogue) return null;
  return (
    <>
      <Settings key={`s${version}`} catalogue={catalogue} onSaved={load} />
      <section className={card} aria-labelledby="rc-a-list" data-admin-residents>
        <h2 id="rc-a-list" className="text-lg font-bold text-sea-900">{a.listTitle}</h2>
        {stats && (
          <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
            {([["residents", stats.residents], ["plastic", stats.plastic], ["waiting", stats.waiting], ["businesses", stats.businesses], ["offers", stats.offers]] as const).map(([k, n]) => (
              <div key={k} className="flex flex-col-reverse justify-end rounded-lg bg-sea-50 p-3">
                <dt className="text-sm text-slate-600">{a.stats[k]}</dt><dd className="text-2xl font-bold text-sea-900">{n}</dd>
              </div>
            ))}
          </dl>
        )}
        <Applications key={`l${version}`} onChanged={changed} onLetters={setLetters} />
      </section>
      <AddResident designs={designs.filter((d) => d.active)} areas={catalogue.resident.postcodes} onAdded={changed} />
    </>
  );
}

function Settings({ catalogue, onSaved }: { catalogue: PassCatalogue; onSaved: () => Promise<void> }) {
  const { supabase, t } = useAdmin();
  const a = t.pass.admin.residents;
  const feedback = useFeedback(t);
  const rc = catalogue.resident;
  const pounds = (pence: number) => (pence / 100).toFixed(2);
  // payments_off still means applications are switched on; only the missing payments hold them back.
  const [open, setOpen] = useState(rc.state !== "closed");
  const [visitor, setVisitor] = useState(catalogue.visitor);
  const [charge, setCharge] = useState(rc.fee_pence > 0);
  const [fee, setFee] = useState(rc.fee_pence > 0 ? pounds(rc.fee_pence) : "");
  const [chargePlastic, setChargePlastic] = useState(rc.plastic_fee_pence > 0);
  const [plasticFee, setPlasticFee] = useState(rc.plastic_fee_pence > 0 ? pounds(rc.plastic_fee_pence) : "");
  const [letter, setLetter] = useState(rc.letter);
  const [placeEn, setPlaceEn] = useState(rc.place_en ?? "");
  const [placeCy, setPlaceCy] = useState(rc.place_cy ?? "");
  const [areas, setAreas] = useState(rc.postcodes.join(", "));
  const [reason, setReason] = useState("");

  // The section switch hides whether applications are on, so read the flag itself.
  useEffect(() => {
    supabase.from("feature_flags").select("enabled").eq("key", "pass.resident_card").single().then(({ data }) => {
      if (data) setOpen(Boolean(data.enabled));
    });
  }, [supabase]);

  const feePence = charge ? poundsToPence(fee) : 0;
  const plasticPence = chargePlastic ? poundsToPence(plasticFee) : 0;
  const feeOk = (on: boolean, pence: number | null) => !on || (pence !== null && pence >= 30 && pence <= 10000);
  const valid = feeOk(charge, feePence) && feeOk(chargePlastic, plasticPence) && isValidReason(reason)
    && (placeEn.trim() === "") === (placeCy.trim() === "") && (letter || placeEn.trim() !== "");
  const needsPayments = (charge || chargePlastic) && !catalogue.payments;

  async function save() {
    const { error } = await supabase.rpc("admin_set_resident_card", {
      p_open: open, p_visitor: visitor, p_fee_pence: feePence, p_plastic_fee_pence: plasticPence, p_letter: letter,
      p_place_en: placeEn, p_place_cy: placeCy, p_postcodes: areas.split(/[\s,]+/).filter(Boolean), p_reason: reason,
    });
    if (error) return feedback.fail(error);
    await onSaved();
  }

  const check = "mt-0.5 h-5 w-5 flex-none";
  const row = "flex items-start gap-3 font-medium";
  return (
    <section className={card} aria-labelledby="rc-a-settings" data-admin-resident-settings>
      <h2 id="rc-a-settings" className="text-lg font-bold text-sea-900">{a.settingsTitle}</h2>
      <p className="text-sm text-slate-600">{a.settingsIntro}</p>
      <div className="mt-4 space-y-4">
        <label className={row}><input type="checkbox" role="switch" className={check} checked={open} onChange={(e) => setOpen(e.target.checked)} />
          <span>{a.open}<span className="block text-sm font-normal text-slate-600">{a.openHint}</span></span></label>
        <label className={row}><input type="checkbox" role="switch" className={check} checked={visitor} onChange={(e) => setVisitor(e.target.checked)} />
          <span>{a.visitor}<span className="block text-sm font-normal text-slate-600">{a.visitorHint}</span></span></label>

        <FeeRow id="fee" on={charge} setOn={setCharge} label={a.charge} hint={a.chargeHint} value={fee} setValue={setFee} bad={!feeOk(charge, feePence)} />
        <FeeRow id="plastic-fee" on={chargePlastic} setOn={setChargePlastic} label={a.chargePlastic} hint={a.chargePlasticHint} value={plasticFee} setValue={setPlasticFee} bad={!feeOk(chargePlastic, plasticPence)} />
        {needsPayments && <p role="status" className="rounded-md bg-sun-300/60 p-3 text-sm font-semibold text-sea-900">{a.needsPayments}</p>}

        <label className={row}><input type="checkbox" role="switch" className={check} checked={letter} onChange={(e) => setLetter(e.target.checked)} />
          <span>{a.letter}<span className="block text-sm font-normal text-slate-600">{a.letterHint}</span></span></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-medium">{a.placeEn}
            <input className={inputClass} value={placeEn} onChange={(e) => setPlaceEn(e.target.value)} maxLength={300} /></label>
          <label className="block text-sm font-medium">{a.placeCy}
            <input className={inputClass} lang="cy" value={placeCy} onChange={(e) => setPlaceCy(e.target.value)} maxLength={300} /></label>
        </div>
        <p className="text-sm text-slate-600">{a.placeHint}</p>
        <label className="block text-sm font-medium">{a.areas}
          <input className={inputClass} value={areas} onChange={(e) => setAreas(e.target.value)} aria-describedby="rc-areas-hint" />
          <span id="rc-areas-hint" className="mt-0.5 block text-xs text-slate-500">{a.areasHint}</span></label>
        <ReasonField t={t} id="rc-settings-reason" value={reason} onChange={setReason} />
        <button type="button" className={buttonPrimary} disabled={!valid} onClick={() => void save()}>{t.admin.common.save}</button>
      </div>
      {feedback.node}
    </section>
  );
}

function FeeRow({ id, on, setOn, label, hint, value, setValue, bad }: {
  id: string; on: boolean; setOn: (v: boolean) => void; label: string; hint: string; value: string; setValue: (v: string) => void; bad: boolean;
}) {
  const { t } = useAdmin();
  const a = t.pass.admin;
  return (
    <div className="space-y-2" data-admin-fee={id}>
      <label className="flex items-start gap-3 font-medium">
        <input type="checkbox" role="switch" className="mt-0.5 h-5 w-5 flex-none" checked={on} onChange={(e) => setOn(e.target.checked)} />
        <span>{label}<span className="block text-sm font-normal text-slate-600">{hint}</span></span>
      </label>
      {on && (
        <label className="ml-8 block w-48 text-sm font-medium">{a.price}
          <input className={inputClass} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} aria-invalid={bad} aria-describedby={`rc-${id}-hint`} />
          <span id={`rc-${id}-hint`} className={`mt-0.5 block text-xs ${bad ? "text-alert-700" : "text-slate-500"}`}>{a.residents.feeRange}</span>
        </label>
      )}
    </div>
  );
}

function Applications({ onChanged, onLetters }: { onChanged: () => void; onLetters: (l: Letter[]) => void }) {
  const { supabase, t } = useAdmin();
  const a = t.pass.admin.residents;
  const feedback = useFeedback(t);
  const [status, setStatus] = useState<Status>("awaiting_proof");
  const [rows, setRows] = useState<ApplicationRow[] | null>(null);

  useEffect(() => {
    let active = true;
    supabase.rpc("admin_resident_applications", { p_status: status, p_limit: 500 }).then(({ data, error }) => {
      if (!active) return;
      if (error) feedback.fail(error);
      else setRows(data as ApplicationRow[]);
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, status]);

  async function print(ids: string[]) {
    const { data, error } = await supabase.rpc("admin_resident_letters", { p_ids: ids });
    if (error) return feedback.fail(error);
    onLetters(data as Letter[]);
  }
  const unsent = status === "awaiting_proof" ? (rows ?? []).filter((r) => r.proof === "letter" && !r.letter_sent_at).slice(0, 100) : [];

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="block w-64 text-sm font-medium">{t.pass.admin.filter}
          <select className={inputClass} value={status} onChange={(e) => { setRows(null); setStatus(e.target.value as Status); }}>
            {(["awaiting_proof", "approved", "declined"] as const).map((s) => <option key={s} value={s}>{a.status[s]}</option>)}
          </select>
        </label>
        <button type="button" className={buttonPrimary} disabled={unsent.length === 0} onClick={() => void print(unsent.map((r) => r.id))} data-print-letters>
          {format(a.printLetters, { count: unsent.length })}
        </button>
      </div>
      {feedback.node}
      {rows?.length === 0 && <p className="mt-3 text-slate-600">{a.none}</p>}
      <ul className="mt-3 space-y-3">
        {rows?.map((r) => <Application key={r.id} row={r} onChanged={onChanged} onReprint={() => print([r.id])} />)}
      </ul>
    </div>
  );
}

function Application({ row, onChanged, onReprint }: { row: ApplicationRow; onChanged: () => void; onReprint: () => Promise<void> }) {
  const { supabase, t, locale } = useAdmin();
  const a = t.pass.admin.residents;
  const feedback = useFeedback(t);
  const [reason, setReason] = useState("");
  async function decide(approve: boolean) {
    const { error } = await supabase.rpc("admin_resident_decide", { p_id: row.id, p_approve: approve, p_reason: reason });
    if (error) return feedback.fail(error);
    onChanged();
  }
  const waiting = row.status === "awaiting_proof";
  return (
    <li className="rounded-lg border border-slate-200 p-3" data-admin-application={row.status}>
      <p className="font-semibold">{row.name_on_card}{row.card_number && ` · ${row.card_number}`}</p>
      <p className="text-sm text-slate-600">
        {t.pass.admin.member}: {row.member ?? t.market.inbox.deletedMember} · {row.plastic ? a.plastic : a.digital}
        {row.no_smartphone && ` · ${a.noSmartphone}`}
        {row.amount_pence > 0 && ` · ${formatPrice(row.amount_pence, locale)}`}
        {row.order_status === "awaiting_payment" && ` · ${t.pass.mine.orderStatus.awaiting_payment}`}
        {` · ${format(a.applied, { date: formatDate(row.created_at, locale) })}`}
      </p>
      {waiting && <p className="mt-1 text-sm">{[row.address_line1, row.address_line2, row.town, row.postcode].filter(Boolean).join(", ")}</p>}
      {row.same_postcode > 0 && <p className="text-sm text-slate-600">{format(a.samePostcode, { count: row.same_postcode })}</p>}
      {waiting && (
        <p className="mt-1 text-sm font-semibold text-teal-700">
          {row.proof === "in_person" ? a.waitingPerson : row.letter_sent_at ? format(a.letterPrinted, { date: formatDate(row.letter_sent_at, locale) }) : a.letterToPrint}
        </p>
      )}
      {row.decision_note && <p className="mt-1 text-sm text-slate-700">{row.decision_note}</p>}
      {row.status !== "declined" && (
        <div className="mt-2 space-y-2">
          <ReasonField t={t} id={`rc-${row.id}`} value={reason} onChange={setReason} />
          <p className="text-xs text-slate-500">{waiting ? a.reasonShown : a.cancelHint}</p>
          <div className="flex flex-wrap gap-2">
            {waiting && <button type="button" className={buttonPrimary} disabled={!isValidReason(reason)} onClick={() => void decide(true)}>{a.approve}</button>}
            <button type="button" className={buttonSecondary} disabled={!isValidReason(reason)} onClick={() => void decide(false)}>{waiting ? a.decline : a.cancelCard}</button>
            {waiting && row.proof === "letter" && row.letter_sent_at && <button type="button" className={buttonSecondary} onClick={() => void onReprint()}>{a.reprint}</button>}
          </div>
        </div>
      )}
      {feedback.node}
    </li>
  );
}

function AddResident({ designs, areas, onAdded }: { designs: DesignRow[]; areas: string[]; onAdded: () => void }) {
  const { supabase, t, locale } = useAdmin();
  const a = t.pass.admin.residents;
  const feedback = useFeedback(t);
  const [name, setName] = useState("");
  const [address, setAddress] = useState(emptyAddress);
  const [design, setDesign] = useState("");
  const [reason, setReason] = useState("");
  const chosen = design || designs[0]?.code || "";
  const valid = isCardName(name) && isAddressFilled(address) && isResidentPostcode(address.postcode, areas) && !!chosen && isValidReason(reason);
  async function add(e: React.FormEvent) {
    e.preventDefault();
    const { error } = await supabase.rpc("admin_resident_add", {
      p_name: name, p_design: chosen, p_line1: address.line1, p_line2: address.line2, p_town: address.town, p_postcode: address.postcode, p_reason: reason,
    });
    if (error) return feedback.fail(error);
    feedback.ok(a.added);
    setName("");
    setAddress(emptyAddress);
    setReason("");
    onAdded();
  }
  return (
    <section className={card} aria-labelledby="rc-a-add">
      <h2 id="rc-a-add" className="text-lg font-bold text-sea-900">{a.addTitle}</h2>
      <p className="text-sm text-slate-600">{a.addIntro}</p>
      <form onSubmit={add} autoComplete="off" className="mt-3 max-w-xl space-y-3" data-admin-resident-add>
        <label className="block text-sm font-medium">{t.pass.order.nameOnCard}
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={26} required /></label>
        <AddressInputs value={address} onChange={setAddress} t={t} />
        <label className="block text-sm font-medium">{t.pass.order.designLegend}
          <select className={inputClass} value={chosen} onChange={(e) => setDesign(e.target.value)}>
            {designs.map((d) => <option key={d.code} value={d.code}>{localName(d, locale)}</option>)}
          </select></label>
        <label className="block text-sm font-medium">{a.addProof}
          <input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} required /></label>
        <button type="submit" className={buttonPrimary} disabled={!valid}>{a.add}</button>
      </form>
      {feedback.node}
    </section>
  );
}

/** One bilingual A4 letter each, with the address placed for a DL window envelope. Codes can't be shown again. */
function LetterSheet({ letters, onClose }: { letters: Letter[]; onClose: () => void }) {
  const { t } = useAdmin();
  const a = t.pass.admin.residents;
  const site = publicEnv.NEXT_PUBLIC_SITE_URL.replace(/\/+$/, "");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 print:hidden">
        <button type="button" className={buttonPrimary} onClick={() => window.print()}>{a.printNow}</button>
        <button type="button" className={buttonSecondary} onClick={onClose}>{a.closeLetters}</button>
      </div>
      <p className="text-slate-700 print:hidden">{a.printLettersIntro}</p>
      <div className="pass-print-sheet bg-white">
        {letters.map((l) => (
          <article key={l.id} className="pass-print-page w-[190mm] p-[10mm] text-[11pt] leading-snug text-black" data-resident-letter>
            <address className="mb-[18mm] mt-[30mm] whitespace-pre-line not-italic">
              {[l.name, l.address_line1, l.address_line2, l.town, l.postcode].filter(Boolean).join("\n")}
            </address>
            <p className="my-[8mm] rounded border-2 border-black p-[4mm] text-center font-mono text-[24pt] font-bold tracking-widest">{l.code}</p>
            {(["cy", "en"] as const).map((lang) => {
              const x = getDictionary(lang).pass.letter;
              return (
                <div key={lang} lang={lang} className="mt-[8mm] space-y-[2mm]">
                  <p className="text-[14pt] font-bold">{x.title}</p>
                  <p>{format(x.body, { url: `${site}/${lang}/account/puffin-card/` })}</p>
                  <p>{format(x.expires, { date: longDate(l.expires, lang) })}</p>
                  <p>{x.notYou}</p>
                </div>
              );
            })}
          </article>
        ))}
      </div>
    </div>
  );
}
