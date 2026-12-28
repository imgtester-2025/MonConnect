"use client";

import { useCallback, useEffect, useState } from "react";
import { inputClass } from "@/components/auth/field";
import { buttonPrimary, buttonSecondary, card } from "@/components/admin/ui";
import type { OrgContext } from "@/components/business/dashboard";
import { usePassCatalogue } from "@/components/pass/use-catalogue";
import { useSiteState } from "@/components/site-state";
import { errorText } from "@/lib/admin/access";
import { format } from "@/lib/i18n";
import { localName, scannerUrl } from "@/lib/pass";
import { publicEnv } from "@/lib/env";
import { QrCode } from "@/components/pass/qr";
import { byName } from "@/lib/sort";
import { getSupabase } from "@/lib/supabase/client";

interface OfferRow { id: string; category_code: string; title: string; details: string | null; active: boolean }

/** A business's own Puffin Card offers. Free for every listed business; RLS limits edits to its team. */
export function PassOffersPanel({ ctx }: { ctx: OrgContext }) {
  const supabase = getSupabase()!;
  const catalogue = usePassCatalogue(supabase);
  const b = ctx.t.pass.business;
  const { puffinCard, puffinSoon } = useSiteState();
  const [rows, setRows] = useState<OfferRow[] | null>(null);
  const [category, setCategory] = useState("");
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [discount, setDiscount] = useState<{ percent: number; months: number; eligible: boolean } | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from("pass_offers").select("id, category_code, title, details, active")
      .eq("organisation_id", ctx.org.id).order("created_at");
    setRows((data ?? []) as OfferRow[]);
    const { data: d } = await supabase.rpc("pass_partner_discount", { p_org: ctx.org.id });
    setDiscount(d as typeof discount);
  }, [supabase, ctx.org.id]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (catalogue && catalogue !== "error") setCategory((c) => c || catalogue.categories[0]?.code || "");
  }, [catalogue]);

  if (!rows || !catalogue || catalogue === "error") return null;
  // A business with offers keeps its scanner and controls: cards already issued still work.
  if (!puffinCard && rows.length === 0) return null;

  async function run(op: PromiseLike<{ error: unknown }>) {
    setError(null);
    const { error: err } = await op;
    if (err) setError(errorText(err));
    await load();
    return !err;
  }
  const catName = (code: string) => {
    const c = catalogue.categories.find((x) => x.code === code);
    return c ? localName(c, ctx.locale) : code;
  };

  return (
    <section className={`${card} mt-6`} aria-labelledby="pp-biz" data-pass-business-offers>
      <h2 id="pp-biz" className="text-lg font-bold text-sea-900">{b.title}</h2>
      <p className="text-sm text-slate-600">{puffinCard ? b.intro : puffinSoon ? b.sectionSoon : b.sectionOff}</p>
      {discount && discount.percent > 0 && (
        <p className="mt-2 rounded-lg bg-sun-300/60 p-3 text-sm font-semibold text-sea-900" data-pass-partner={discount.eligible ? "yes" : "no"}>
          {format(discount.eligible ? b.partnerOn : b.partnerHint, { percent: discount.percent, months: discount.months })}
        </p>
      )}
      {error && <p role="alert" className="mt-2 rounded-md bg-alert-100 p-2 text-sm text-alert-700">{error}</p>}
      {rows.length === 0 ? <p className="mt-3 text-slate-600">{b.none}</p> : (
        <ul className="mt-3 divide-y divide-slate-100">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm text-slate-600">{catName(r.category_code)}{!r.active && ` · ${b.paused}`}</p>
                <p className="font-semibold">{r.title}</p>
                {r.details && <p className="text-sm text-slate-600">{r.details}</p>}
              </div>
              <div className="flex gap-2">
                <button type="button" className={buttonSecondary} onClick={() => void run(supabase.from("pass_offers").update({ active: !r.active }).eq("id", r.id))}>
                  {r.active ? b.pause : b.resume}
                </button>
                <button type="button" className={buttonSecondary} onClick={() => void run(supabase.from("pass_offers").delete().eq("id", r.id))}>{b.delete}</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <form
        className="mt-4 grid gap-3 sm:grid-cols-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await run(supabase.from("pass_offers").insert({
            organisation_id: ctx.org.id, category_code: category, title: title.trim(), details: details.trim() || null,
          }));
          if (ok) {
            setTitle("");
            setDetails("");
          }
        }}
      >
        <label className="block text-sm font-medium">{b.category}
          <select className={inputClass} value={category} onChange={(e) => setCategory(e.target.value)}>
            {byName(catalogue.categories, ctx.locale).map((c) => <option key={c.code} value={c.code}>{localName(c, ctx.locale)}</option>)}
          </select>
        </label>
        <label className="block text-sm font-medium">{b.offerTitle}
          <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} minLength={3} maxLength={80} required aria-describedby="pp-offer-hint" />
          <span id="pp-offer-hint" className="mt-0.5 block text-xs text-slate-500">{b.offerTitleHint}</span>
        </label>
        <label className="block text-sm font-medium sm:col-span-2">{b.details}
          <input className={inputClass} value={details} onChange={(e) => setDetails(e.target.value)} maxLength={300} />
        </label>
        <div><button type="submit" className={buttonPrimary} disabled={title.trim().length < 3}>{b.add}</button></div>
      </form>
      <ScannerAndStats ctx={ctx} />
    </section>
  );
}

function ScannerAndStats({ ctx }: { ctx: OrgContext }) {
  const supabase = getSupabase()!;
  const b = ctx.t.pass.business;
  const canManage = ctx.role !== "editor";
  const [scanner, setScanner] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [stats, setStats] = useState<{ this_month: number; last_month: number; total: number; by_offer: { title: string; count: number }[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadScanner = useCallback(async (reset = false) => {
    if (!canManage) return;
    const { data, error: err } = await supabase.rpc("business_pass_scanner", { p_org: ctx.org.id, p_reset: reset });
    if (err) return setError(errorText(err));
    setScanner(data as string);
  }, [supabase, ctx.org.id, canManage]);
  useEffect(() => {
    void loadScanner();
    supabase.rpc("business_pass_stats", { p_org: ctx.org.id }).then(({ data }) => setStats(data as typeof stats));
  }, [loadScanner, supabase, ctx.org.id]);

  const link = scanner ? scannerUrl(publicEnv.NEXT_PUBLIC_SITE_URL, ctx.locale, scanner) : "";
  return (
    <div className="mt-6 grid gap-6 border-t border-slate-100 pt-5 md:grid-cols-2">
      <div data-pass-scanner-link>
        <h3 className="font-bold text-sea-900">{b.scannerTitle}</h3>
        {!canManage ? <p className="mt-1 text-sm text-slate-600">{b.managerOnly}</p> : (
          <>
            <p className="mt-1 text-sm text-slate-600">{b.scannerIntro}</p>
            {link && (
              <>
                <QrCode value={link} label={b.scannerQr} className="mt-3 h-40 w-40" />
                <p className="text-xs text-slate-500">{b.scannerQr}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" className={buttonSecondary} onClick={() => {
                    void navigator.clipboard?.writeText(link).then(() => setCopied(true));
                  }}>{copied ? b.copied : b.copy}</button>
                  <button type="button" className={buttonSecondary} onClick={() => {
                    setCopied(false);
                    void loadScanner(true);
                  }}>{b.reset}</button>
                </div>
              </>
            )}
            {error && <p role="alert" className="mt-2 text-sm text-alert-700">{error}</p>}
          </>
        )}
      </div>
      <div data-pass-stats>
        <h3 className="font-bold text-sea-900">{b.statsTitle}</h3>
        {stats && (
          <>
            <p className="mt-1 font-display text-3xl font-semibold text-teal-700">{format(b.thisMonth, { count: stats.this_month })}</p>
            <p className="text-sm text-slate-700">{format(b.lastMonth, { count: stats.last_month })} · {format(b.total, { count: stats.total })}</p>
            <ul className="mt-2 space-y-1 text-sm">
              {stats.by_offer.map((o) => <li key={o.title}>{o.title}: <span className="font-semibold">{o.count}</span></li>)}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
