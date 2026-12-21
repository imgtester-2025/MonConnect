"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useState } from "react";
import { Notice } from "@/components/auth/field";
import { pillPrimary } from "@/components/pass/landing";
import { errorText } from "@/lib/admin/access";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { longDate } from "@/lib/pass";

export interface ScanOffer { id: string; category: string; title: string; details: string | null; covered: boolean }
export interface ScanResultData {
  scanner: boolean; business?: string; found?: boolean; valid?: boolean; status?: string; name?: string; card_end?: string;
  valid_until?: string; demo?: boolean; used_today?: number; limit_reached?: boolean; offers?: ScanOffer[];
}

/** What staff see after scanning a card on their business's scanner: the card's state and their own offer. */
export function ScanResult({ supabase, scanner, token, result, locale, t, onAgain }: {
  supabase: SupabaseClient; scanner: string; token: string; result: ScanResultData; locale: Locale; t: Dictionary; onAgain?: () => void;
}) {
  const s = t.pass.scan;
  const v = t.pass.verify;
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!result.found) return <Notice tone="error">{v.notFound}</Notice>;
  const valid = !!result.valid;
  const covered = (result.offers ?? []).filter((o) => o.covered);
  const other = (result.offers ?? []).filter((o) => !o.covered);

  async function record(offer: string) {
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase.rpc("pass_record_visit", { p_scanner: scanner, p_token: token, p_offer: offer });
    setBusy(false);
    if (err) return setError(errorText(err));
    setDone(format(s.recorded, { count: Number((data as { this_month: number }).this_month) }));
  }

  return (
    <div className="mt-4 space-y-4" data-pass-scan={valid ? "valid" : "invalid"}>
      <p role="status" className={`flex items-center gap-3 rounded-2xl p-4 font-display text-3xl font-semibold ${valid ? "bg-mint-100 text-teal-700" : "bg-alert-100 text-alert-700"}`}>
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-9 w-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          {valid ? <path d="M4 12l5 5L20 6" /> : <path d="M6 6l12 12M18 6L6 18" />}
        </svg>
        {valid ? v.valid : v.invalid}
      </p>
      {result.demo && <Notice tone="info">{v.demo}</Notice>}
      <ul className="space-y-1 text-lg text-slate-800">
        <li>{format(v.holder, { name: result.name ?? "" })}</li>
        <li>{format(v.cardEnd, { digits: result.card_end ?? "" })}</li>
        {result.valid_until && <li>{format(valid || result.status !== "active" ? v.validUntil : v.expiredOn, { date: longDate(result.valid_until, locale) })}</li>}
      </ul>
      {valid && (
        <section aria-labelledby="scan-offer" className="rounded-2xl bg-white p-4 shadow-sm ring-2 ring-sun-400">
          <h2 id="scan-offer" className="text-lg font-semibold text-sea-900">{s.yourOffer}</h2>
          {covered.length === 0 && other.length === 0 && <p className="mt-1 text-slate-700">{s.noOffers}</p>}
          <ul className="mt-2 space-y-3">
            {covered.map((o) => (
              <li key={o.id} className="rounded-xl bg-mint-100 p-3">
                <p className="font-display text-2xl font-semibold text-sea-900">{o.title}</p>
                {o.details && <p className="text-slate-700">{o.details}</p>}
                {!done && !result.limit_reached && (
                  <button type="button" className={`${pillPrimary} mt-3`} disabled={busy} onClick={() => void record(o.id)} data-pass-given>
                    {busy ? s.recording : s.given}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {other.map((o) => <p key={o.id} className="mt-2 text-sm text-slate-600">{format(s.notCovered, { offer: o.title })}</p>)}
          {result.limit_reached && !done && <p role="alert" className="mt-3 font-semibold text-alert-700">{s.usedToday}</p>}
          {done && <p role="status" className="mt-3 font-semibold text-teal-700" data-pass-recorded>{done}</p>}
          {error && <p role="alert" className="mt-3 text-alert-700">{error}</p>}
        </section>
      )}
      {onAgain && <button type="button" className={pillPrimary} onClick={onAgain}>{s.scanAnother}</button>}
    </div>
  );
}
