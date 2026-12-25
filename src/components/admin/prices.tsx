"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { buttonPrimary, card, ReasonField, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { isValidReason } from "@/lib/admin/access";
import { penceFromInput } from "@/lib/business/model";

interface PriceRow {
  /** "plan:premium:month" or "space:header" */
  key: string;
  label: string;
  pence: number | null;
}

const text = (pence: number | null) => (pence === null ? "" : pence % 100 === 0 ? String(pence / 100) : (pence / 100).toFixed(2));

/** Every plan and advert price in one form. Each change is audited with the reason given. */
export function PriceSettings() {
  const { supabase, t, locale } = useAdmin();
  const a = t.founding.admin;
  const feedback = useFeedback(t);
  const [plans, setPlans] = useState<{ code: string; name: string; month: PriceRow; year: PriceRow }[]>([]);
  const [spaces, setSpaces] = useState<PriceRow[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [p, s] = await Promise.all([
      supabase.from("subscription_plans").select("code, name_en, name_cy, prices:plan_prices(billing_interval, amount_pence)")
        .eq("kind", "directory").neq("code", "basic").order("rank"),
      supabase.from("placements").select("code, name_en, name_cy, monthly_pence").order("code"),
    ]);
    const failed = p.error ?? s.error;
    if (failed) return feedback.fail(failed);
    const name = (x: { name_en: string; name_cy: string }) => (locale === "cy" ? x.name_cy : x.name_en);
    const planRows = (p.data ?? []).map((x) => {
      const row = (interval: string, label: string): PriceRow => ({
        key: `plan:${x.code}:${interval}`, label, pence: x.prices.find((y) => y.billing_interval === interval)?.amount_pence ?? null,
      });
      return { code: x.code, name: name(x), month: row("month", a.monthly), year: row("year", a.yearly) };
    });
    const spaceRows = (s.data ?? []).map((x) => ({ key: `space:${x.code}`, label: name(x), pence: x.monthly_pence as number | null }));
    setPlans(planRows);
    setSpaces(spaceRows);
    setDrafts(Object.fromEntries([...planRows.flatMap((x) => [x.month, x.year]), ...spaceRows].map((r) => [r.key, text(r.pence)])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, locale]);
  useEffect(() => void load(), [load]);

  async function save() {
    const rows = [...plans.flatMap((x) => [x.month, x.year]), ...spaces];
    const next = rows.map((r) => ({ ...r, next: penceFromInput(drafts[r.key] ?? "") }));
    if (next.some((r) => r.next === undefined)) return feedback.fail(a.priceInvalid);
    const changed = next.filter((r) => r.next !== r.pence);
    if (changed.length === 0) return feedback.fail(a.nothingChanged);
    setBusy(true);
    for (const r of changed) {
      const [kind, code, interval] = r.key.split(":");
      const { error } = kind === "plan"
        ? await supabase.rpc("admin_set_plan_price", { p_plan: code, p_interval: interval, p_pence: r.next, p_reason: reason })
        : await supabase.rpc("admin_set_placement_price", { p_placement: code, p_pence: r.next, p_reason: reason });
      if (error) {
        setBusy(false);
        await load();
        return feedback.fail(error);
      }
    }
    setBusy(false);
    setReason("");
    await load();
    feedback.ok(t.admin.common.saved);
  }

  const field = (r: PriceRow) => (
    <label key={r.key} className="block text-sm font-medium">{r.label}
      <input inputMode="decimal" value={drafts[r.key] ?? ""} onChange={(e) => setDrafts({ ...drafts, [r.key]: e.target.value })}
        aria-invalid={penceFromInput(drafts[r.key] ?? "") === undefined} data-price={r.key} className={inputClass} />
    </label>
  );

  return (
    <section className={card} aria-labelledby="prices-heading" data-price-settings>
      <h2 id="prices-heading" className="text-lg font-bold text-sea-900">{a.pricesTitle}</h2>
      <p className="mt-1 text-sm text-slate-600">{a.pricesIntro}</p>
      <form onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}>
        <div className="mt-3 grid gap-4 md:grid-cols-3">
          {plans.map((p) => (
            <fieldset key={p.code} className="rounded-lg border border-slate-200 p-3">
              <legend className="px-1 font-semibold text-sea-900">{p.name}</legend>
              <div className="grid grid-cols-2 gap-3">{field(p.month)}{field(p.year)}</div>
            </fieldset>
          ))}
        </div>
        <fieldset className="mt-4 rounded-lg border border-slate-200 p-3">
          <legend className="px-1 font-semibold text-sea-900">{a.space}</legend>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{spaces.map(field)}</div>
        </fieldset>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div className="min-w-[min(16rem,100%)] flex-1"><ReasonField t={t} value={reason} onChange={setReason} id="prices-reason" /></div>
          <button type="submit" className={buttonPrimary} disabled={busy || !isValidReason(reason)}>{t.admin.common.save}</button>
        </div>
      </form>
      {feedback.node}
    </section>
  );
}
