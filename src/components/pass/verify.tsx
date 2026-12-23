"use client";

import { useEffect, useState } from "react";
import { Notice } from "@/components/auth/field";
import { PassCard } from "@/components/pass/pass-card";
import { usePassCatalogue } from "@/components/pass/use-catalogue";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { categoryList, isPassToken, longDate, SCANNER_STORAGE_KEY, type CardKind } from "@/lib/pass";
import { ScanResult, type ScanResultData } from "@/components/pass/scan-result";
import { getSupabase } from "@/lib/supabase/client";

interface Result {
  found: boolean; valid?: boolean; status?: string; name?: string; card_end?: string; valid_until?: string;
  categories?: string[]; design?: string; demo?: boolean; kind?: CardKind;
}

/** What staff at a business see after scanning a card's QR code. */
export function PassVerify({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const catalogue = usePassCatalogue(supabase);
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [result, setResult] = useState<Result | null>(null);
  const [scan, setScan] = useState<{ scanner: string; data: ScanResultData } | null>(null);
  const v = t.pass.verify;

  useEffect(() => {
    setToken(new URLSearchParams(window.location.search).get("t"));
  }, []);
  useEffect(() => {
    if (!supabase || !token) return;
    void (async () => {
      // A device set up as a business's scanner sees that business's offer and can record the visit.
      const saved = window.localStorage.getItem(SCANNER_STORAGE_KEY);
      if (isPassToken(saved)) {
        const { data } = await supabase.rpc("pass_scan", { p_scanner: saved, p_token: token.slice(0, 64) });
        if ((data as ScanResultData | null)?.scanner) {
          setScan({ scanner: saved, data: data as ScanResultData });
          return;
        }
      }
      const { data } = await supabase.rpc("pass_verify", { p_token: token.slice(0, 64) });
      setResult((data ?? { found: false }) as Result);
    })();
  }, [supabase, token]);

  if (!supabase || catalogue === "error") return <Notice tone="info">{t.market.unavailable}</Notice>;
  if (token === null) return <Notice tone="info">{v.missing}</Notice>;
  if (scan && token) {
    return (
      <div>
        <p className="mt-2 font-semibold text-teal-700">{format(t.pass.scan.business, { business: scan.data.business ?? "" })}</p>
        <ScanResult supabase={supabase} scanner={scan.scanner} token={token} result={scan.data} locale={locale} t={t} />
      </div>
    );
  }
  if (!result || !catalogue) return <p className="mt-4 text-slate-600">{t.admin.common.loading}</p>;
  if (!result.found) return <Notice tone="error">{v.notFound}</Notice>;

  const valid = !!result.valid;
  return (
    <div className="mt-4 space-y-4" data-pass-verify={valid ? "valid" : "invalid"}>
      <p role="status" className={`flex items-center gap-3 rounded-2xl p-4 font-display text-3xl font-semibold ${valid ? "bg-mint-100 text-teal-700" : "bg-alert-100 text-alert-700"}`}>
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-9 w-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          {valid ? <path d="M4 12l5 5L20 6" /> : <path d="M6 6l12 12M18 6L6 18" />}
        </svg>
        {valid ? v.valid : v.invalid}
      </p>
      {result.demo && <Notice tone="info">{v.demo}</Notice>}
      <PassCard design={result.design ?? ""} name={result.name ?? ""} detail="" chip={`•••• ${result.card_end ?? ""}`} demo={result.demo} resident={result.kind === "resident"}
        label={format(v.holder, { name: result.name ?? "" })} className="w-full max-w-sm drop-shadow-md" />
      <ul className="space-y-1 text-lg text-slate-800">
        <li>{format(v.holder, { name: result.name ?? "" })}</li>
        <li>{format(v.cardEnd, { digits: result.card_end ?? "" })}</li>
        {result.valid_until && (
          <li>{format(valid || result.status !== "active" ? v.validUntil : v.expiredOn, { date: longDate(result.valid_until, locale) })}</li>
        )}
        <li>{format(v.covers, { list: categoryList(result.categories ?? [], catalogue.categories, locale) })}</li>
      </ul>
      <p className="text-sm text-slate-600">{v.staffHint}</p>
    </div>
  );
}
