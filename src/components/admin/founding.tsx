"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { buttonPrimary, buttonSecondary, card, ReasonField, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { businessHref, DirectoryStatusBadge } from "@/components/business/shared";
import { formatDay } from "@/components/marketplace/shared";
import { isValidReason } from "@/lib/admin/access";
import { reminderDaysFromInput, type FoundingOffer } from "@/lib/business/founding";
import type { DirectoryStatus } from "@/lib/business/model";
import { format } from "@/lib/i18n";
import { href } from "@/lib/routes";

interface Founder {
  id: string;
  name: string;
  slug: string;
  status: DirectoryStatus;
  started: boolean;
  ends_at: string | null;
  free_now: boolean;
  paying: boolean;
  reminders_sent: number;
  email: string | null;
}

/** The founding offer: its terms, who has joined, and the reminders for every free plan. */
export function FoundingAdmin() {
  const { supabase, t, locale } = useAdmin();
  const a = t.founding.admin;
  const feedback = useFeedback(t);
  const [offer, setOffer] = useState<FoundingOffer | null>(null);
  const [founders, setFounders] = useState<Founder[] | null>(null);
  const [plans, setPlans] = useState<{ code: string; name_en: string; name_cy: string }[]>([]);
  const [form, setForm] = useState({ open: false, places: "", months: "", plan: "", reminders: "" });
  const [reason, setReason] = useState("");
  const [removeReason, setRemoveReason] = useState("");

  const load = useCallback(async () => {
    const [o, m, p, r] = await Promise.all([
      supabase.rpc("founding_offer"),
      supabase.rpc("admin_founding_members"),
      supabase.from("subscription_plans").select("code, name_en, name_cy").eq("kind", "directory").eq("active", true).neq("code", "basic").order("rank"),
      supabase.from("site_settings").select("value").eq("key", "plans.reminder_days").maybeSingle(),
    ]);
    const failed = o.error ?? m.error ?? p.error ?? r.error;
    if (failed) return feedback.fail(failed);
    const current = o.data as FoundingOffer;
    setOffer(current);
    setFounders((m.data ?? []) as Founder[]);
    setPlans(p.data ?? []);
    const days = (r.data as { value: unknown } | null)?.value;
    setForm({
      open: current.enabled, places: String(current.places), months: String(current.months), plan: current.plan,
      reminders: Array.isArray(days) ? days.join(", ") : "",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => void load(), [load]);

  async function save() {
    const places = Number(form.places);
    const months = Number(form.months);
    const days = reminderDaysFromInput(form.reminders);
    if (!Number.isInteger(places) || places < 1 || places > 1000 || !Number.isInteger(months) || months < 1 || months > 24 || !days) {
      return feedback.fail(a.invalid);
    }
    const { error } = await supabase.rpc("admin_set_founding_offer", {
      p_open: form.open, p_places: places, p_months: months, p_plan: form.plan, p_reminder_days: days, p_reason: reason,
    });
    if (error) return feedback.fail(error);
    feedback.ok(t.admin.common.saved);
    setReason("");
    await load();
  }

  const state = (f: Founder) =>
    f.paying ? a.paying : !f.free_now ? a.onBasic : !f.started ? (offer && !offer.launched ? a.waitingLaunch : a.waiting) : format(a.freeUntil, { date: formatDay(f.ends_at ?? "", locale) });

  return (
    <section className={card} aria-labelledby="founding-heading" data-founding-admin>
      <h2 id="founding-heading" className="text-lg font-bold text-sea-900">{a.title}</h2>
      <p className="mt-1 text-sm text-slate-600">{a.intro}</p>
      {offer && !offer.launched && <p className="mt-2 text-sm font-semibold text-sea-900">{a.fromLaunch}</p>}
      {offer && (
        <>
          <p className="mt-3 text-xl font-bold text-teal-700">{format(a.counter, { taken: offer.taken, places: offer.places, left: offer.left })}</p>
          <Link href={href(locale, "founding-business")} className="text-sm font-semibold text-teal-700 underline">{a.pageLink}</Link>
          <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}>
            <label className="flex items-center gap-2 font-medium sm:col-span-2">
              <input type="checkbox" role="switch" checked={form.open} onChange={(e) => setForm({ ...form, open: e.target.checked })} className="h-5 w-5" />
              {a.open}
            </label>
            <label className="block text-sm font-medium">{a.places}
              <input inputMode="numeric" value={form.places} onChange={(e) => setForm({ ...form, places: e.target.value })} className={inputClass} />
            </label>
            <label className="block text-sm font-medium">{a.monthsLabel}
              <input inputMode="numeric" value={form.months} onChange={(e) => setForm({ ...form, months: e.target.value })} className={inputClass} />
            </label>
            <label className="block text-sm font-medium">{a.plan}
              <select value={form.plan} onChange={(e) => setForm({ ...form, plan: e.target.value })} className={inputClass}>
                {plans.map((p) => <option key={p.code} value={p.code}>{locale === "cy" ? p.name_cy : p.name_en}</option>)}
              </select>
            </label>
            <label className="block text-sm font-medium">{a.reminders}
              <input value={form.reminders} onChange={(e) => setForm({ ...form, reminders: e.target.value })} className={inputClass} aria-describedby="founding-days-hint" />
              <span id="founding-days-hint" className="mt-0.5 block text-xs font-normal text-slate-500">{a.remindersHint}</span>
            </label>
            <ReasonField t={t} value={reason} onChange={setReason} id="founding-reason" />
            <div className="self-end"><button type="submit" className={buttonPrimary} disabled={!isValidReason(reason)}>{t.admin.common.save}</button></div>
          </form>
        </>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className={buttonSecondary} onClick={async () => {
          const { data, error } = await supabase.rpc("admin_run_plan_endings");
          if (error) return feedback.fail(error);
          const r = data as { reminded: number; ended: number };
          feedback.ok(format(a.ran, { reminded: r.reminded, ended: r.ended }));
          await load();
        }}>{a.runNow}</button>
        <p className="max-w-2xl text-sm text-slate-600">{a.remindersNote}</p>
      </div>
      {feedback.node}

      <h3 className="mt-5 font-semibold text-sea-900">{a.list}</h3>
      {founders === null ? <p className="text-slate-600">{t.admin.common.loading}</p> : founders.length === 0 ? <p className="text-slate-600">{a.none}</p> : (
        <>
          <ul className="mt-2 divide-y divide-slate-100 text-sm">
            {founders.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="flex flex-wrap items-center gap-2">
                  <Link href={businessHref(locale, f.slug)} className="font-semibold text-teal-700 underline">{f.name}</Link>
                  <DirectoryStatusBadge t={t} status={f.status} />
                  {state(f)}
                  {f.reminders_sent > 0 && <> · {format(a.remindersSent, { count: f.reminders_sent })}</>}
                  {f.email && <> · <a href={`mailto:${f.email}`} className="text-teal-700 underline">{f.email}</a></>}
                </span>
                <button type="button" className={buttonSecondary} disabled={!isValidReason(removeReason)} onClick={async () => {
                  const { error } = await supabase.rpc("admin_founding_remove", { p_org: f.id, p_reason: removeReason });
                  if (error) return feedback.fail(error);
                  feedback.ok(a.removed);
                  setRemoveReason("");
                  await load();
                }}>{a.remove}</button>
              </li>
            ))}
          </ul>
          <div className="mt-2 max-w-md">
            <p className="text-sm text-slate-600">{a.removeHint}</p>
            <ReasonField t={t} value={removeReason} onChange={setRemoveReason} id="founding-remove-reason" />
          </div>
        </>
      )}
    </section>
  );
}
