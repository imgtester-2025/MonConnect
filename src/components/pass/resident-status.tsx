"use client";

import { useState } from "react";
import { buttonSecondary } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { pillPrimary } from "@/components/pass/landing";
import { errorText } from "@/lib/admin/access";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { formatPrice, longDate, type PassCatalogue } from "@/lib/pass";
import { getSupabase } from "@/lib/supabase/client";

export interface ApplicationRow {
  id: string; status: "awaiting_proof" | "approved" | "declined" | "withdrawn"; proof: "letter" | "in_person"; name_on_card: string;
  amount_pence: number; code_expires_at: string | null; letter_sent_at: string | null; decision_note: string | null; created_at: string;
}
export const applicationColumns = "id, status, proof, name_on_card, amount_pence, code_expires_at, letter_sent_at, decision_note, created_at";

type CodeResult = "approved" | "wrong" | "expired" | "too_many" | "no_code";

/** A member's latest resident card application while it waits for proof of address, or if it was declined. */
export function ResidentStatus({ row, catalogue, locale, t, onChanged }: {
  row: ApplicationRow; catalogue: PassCatalogue; locale: Locale; t: Dictionary; onChanged: () => Promise<void>;
}) {
  const r = t.pass.resident;
  const supabase = getSupabase();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (row.status === "declined") {
    return (
      <section className="rounded-2xl bg-white p-5 shadow-sm" data-resident-status="declined">
        <h2 className="text-xl font-bold text-sea-900">{r.declinedTitle}</h2>
        {row.decision_note && <p className="mt-2 text-slate-700">{format(r.declinedReason, { reason: row.decision_note })}</p>}
        <p className="mt-2 text-slate-700">{r.declinedHelp}</p>
      </section>
    );
  }
  if (row.status !== "awaiting_proof") return null;

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase!.rpc("resident_confirm_code", { p_code: code });
    setBusy(false);
    if (err) return setError(format(t.pass.order.failed, { message: errorText(err) }));
    if (data !== "approved") return setError(r.codeResult[data as Exclude<CodeResult, "approved">]);
    await onChanged();
  }
  async function withdraw() {
    const { error: err } = await supabase!.rpc("resident_withdraw");
    if (err) return setError(format(t.pass.order.failed, { message: errorText(err) }));
    await onChanged();
  }

  const place = locale === "cy" ? catalogue.resident.place_cy : catalogue.resident.place_en;
  return (
    <section className="rounded-2xl bg-white p-5 shadow-md" aria-labelledby="rc-status" data-resident-status="awaiting_proof">
      <h2 id="rc-status" className="text-xl font-bold text-sea-900">{r.waitingTitle}</h2>
      {row.proof === "in_person" ? (
        <div className="mt-2 space-y-1 text-slate-700">
          <p>{r.proofPersonHint}</p>
          {place && <p className="font-semibold text-slate-800">{place}</p>}
        </div>
      ) : row.letter_sent_at ? (
        <form onSubmit={confirm} className="mt-2 space-y-3">
          <p className="text-slate-700">{format(r.letterSent, { date: longDate(row.letter_sent_at.slice(0, 10), locale) })}</p>
          <label className="block max-w-xs text-sm font-medium">{r.code}
            <input className={`${inputClass} font-mono text-lg uppercase tracking-widest`} value={code} onChange={(e) => setCode(e.target.value)}
              maxLength={12} autoComplete="off" autoCapitalize="characters" spellCheck={false} required />
          </label>
          <button type="submit" className={`${pillPrimary} disabled:opacity-50`} disabled={busy || code.trim().length < 8}>{r.confirmCode}</button>
          {row.code_expires_at && <p className="text-sm text-slate-600">{format(r.codeUntil, { date: longDate(row.code_expires_at.slice(0, 10), locale) })}</p>}
        </form>
      ) : <p className="mt-2 text-slate-700">{r.letterWaiting}</p>}
      {row.amount_pence > 0 && <p className="mt-3 text-sm text-slate-700">{format(r.feeAfter, { price: formatPrice(row.amount_pence, locale) })}</p>}
      {error && <p role="alert" className="mt-3 rounded-md bg-alert-100 p-2 text-sm text-alert-700">{error}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        {confirming ? (
          <>
            <button type="button" className={buttonSecondary} onClick={() => void withdraw()}>{r.withdrawConfirm}</button>
            <button type="button" className={buttonSecondary} onClick={() => setConfirming(false)}>{t.admin.common.cancel}</button>
          </>
        ) : <button type="button" className={buttonSecondary} onClick={() => setConfirming(true)}>{r.withdraw}</button>}
      </div>
    </section>
  );
}
