"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import { fieldLabel, formatDay, localName, SignInPrompt, useMemberId } from "@/components/marketplace/shared";
import type { CommunityBrief, EventModeration } from "@/lib/events";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import {
  addDays, jobCategories, jobContracts, jobHours, jobProblems, jobState, payPeriods, ukToday, welshLevels, type JobDetail, type JobDraft,
} from "@/lib/jobs";
import { href } from "@/lib/routes";
import { byLabel, byName } from "@/lib/sort";
import { getSupabase } from "@/lib/supabase/client";

const empty = (): JobDraft => ({
  title: "", employer: "", description: "", category: "other", hours: "", contract: "", welsh: "", pay_min: "", pay_max: "", pay_period: "hour",
  pay_note: "", location_text: "", community: "", apply_url: "", apply_email: "", apply_phone: "", closes_on: addDays(ukToday(), 30),
});

interface MyJob {
  id: string;
  title: string;
  closes_on: string;
  moderation: EventModeration;
}

/** Post a job, or change one with ?id=. */
export function JobForm({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const f = t.jobs.form;
  const id = useSearchParams().get("id");
  const uid = useMemberId(supabase);
  const [d, setD] = useState<JobDraft>(empty);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [communities, setCommunities] = useState<CommunityBrief[]>([]);
  const [mine, setMine] = useState<MyJob[]>([]);
  const [open, setOpen] = useState<boolean | null>(null);
  const [maxDays, setMaxDays] = useState(60);
  const [problems, setProblems] = useState<string[]>([]);
  const [message, setMessage] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const loadMine = useCallback(async () => {
    if (!supabase || !uid) return;
    const { data } = await supabase.from("jobs").select("id, title, closes_on, moderation").eq("submitted_by", uid).order("created_at", { ascending: false }).limit(50);
    setMine((data ?? []) as MyJob[]);
  }, [supabase, uid]);

  useEffect(() => {
    if (!supabase) return;
    void supabase.rpc("community_list").then(({ data }) => setCommunities((data ?? []) as CommunityBrief[]));
    void supabase.from("feature_flags").select("key, enabled").in("key", ["module.jobs", "module.jobs_posting"])
      .then(({ data }) => setOpen(!!data && data.length === 2 && data.every((x) => x.enabled)));
    void supabase.from("site_settings").select("value").eq("key", "jobs.max_days").maybeSingle()
      .then(({ data }) => { if (typeof data?.value === "number") setMaxDays(data.value); });
  }, [supabase]);
  useEffect(() => void loadMine(), [loadMine]);
  useEffect(() => {
    if (!supabase || !uid || !id) return;
    void supabase.rpc("job_page", { p_id: id }).then(({ data }) => {
      const job = data as JobDetail | null;
      if (!job?.mine) return setMessage({ tone: "error", text: t.jobs.page.notFound });
      const s = (v: string | number | null) => (v === null ? "" : String(v));
      setSavedId(job.id);
      setD({
        title: job.title, employer: s(job.employer), description: job.description, category: job.category, hours: job.hours ?? "", contract: job.contract ?? "",
        welsh: job.welsh ?? "", pay_min: s(job.pay_min), pay_max: s(job.pay_max), pay_period: job.pay_period ?? "hour", pay_note: s(job.pay_note),
        location_text: s(job.location_text), community: job.community?.slug ?? "", apply_url: s(job.apply_url), apply_email: s(job.apply_email),
        apply_phone: s(job.apply_phone), closes_on: s(job.closes_on),
      });
    });
  }, [supabase, uid, id, t]);

  if (!supabase) return <Notice tone="info">{t.jobs.unavailable}</Notice>;
  if (uid === undefined || open === null) return <p className="text-slate-600">{t.jobs.loading}</p>;
  if (uid === null) return <SignInPrompt locale={locale} text={t.jobs.signInToPost} />;
  if (!open) return <Notice tone="info">{f.postingClosed}</Notice>;

  const set = (k: keyof JobDraft, v: string) => setD((prev) => ({ ...prev, [k]: v }));
  const field = (k: keyof JobDraft, label: string, max: number, props: React.InputHTMLAttributes<HTMLInputElement> = {}, hint?: string) => (
    <label className="block" htmlFor={`job-${k}`}>
      <span className={fieldLabel}>{label}</span>
      <input id={`job-${k}`} className={inputClass} maxLength={max} value={d[k]} onChange={(e) => set(k, e.target.value)} aria-describedby={hint ? `job-${k}-hint` : undefined} {...props} />
      {hint && <span id={`job-${k}-hint`} className="mt-0.5 block text-xs text-slate-600">{hint}</span>}
    </label>
  );
  const choice = <V extends string>(k: keyof JobDraft, label: string, values: readonly V[], names: Record<V, string>, blank?: string) => (
    <label className="block" htmlFor={`job-${k}`}>
      <span className={fieldLabel}>{label}</span>
      <select id={`job-${k}`} className={inputClass} value={d[k]} onChange={(e) => set(k, e.target.value)}>
        {blank !== undefined && <option value="">{blank}</option>}
        {values.map((v) => <option key={v} value={v}>{names[v]}</option>)}
      </select>
    </label>
  );

  async function save() {
    const found = jobProblems(d, t, maxDays);
    setProblems(found);
    setMessage(null);
    if (found.length) return;
    setBusy(true);
    const { data, error } = await supabase!.rpc("job_save", { p_id: savedId, p: d });
    setBusy(false);
    if (error) return setMessage({ tone: "error", text: error.message });
    const r = data as { id: string; moderation: EventModeration };
    setSavedId(r.id);
    setMessage({ tone: "info", text: r.moderation === "published" ? f.publishedSaved : f.pendingSaved });
    void loadMine();
  }

  async function remove() {
    setBusy(true);
    const { error } = await supabase!.rpc("job_delete", { p_id: savedId });
    setBusy(false);
    setConfirming(false);
    if (error) return setMessage({ tone: "error", text: error.message });
    setSavedId(null);
    setD(empty());
    setMessage({ tone: "info", text: f.deleted });
    void loadMine();
  }

  const sorted = byName(communities, locale);
  const legend = "font-display text-lg font-semibold text-sea-900";
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
      <form className="min-w-0 space-y-5 rounded-xl bg-white p-5 shadow-sm sm:p-6" onSubmit={(e) => { e.preventDefault(); void save(); }} noValidate>
        <div>
          <h1 className="text-3xl font-bold text-sea-900">{savedId ? f.editTitle : f.newTitle}</h1>
          <p className="mt-2 text-slate-700">{f.intro}</p>
          <p className="mt-2 text-sm text-slate-700">{f.rules}</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {field("title", f.title, 160)}
          {field("employer", f.employer, 160)}
        </div>
        <label className="block" htmlFor="job-description">
          <span className={fieldLabel}>{f.description}</span>
          <textarea id="job-description" className={inputClass} rows={8} maxLength={5000} value={d.description} onChange={(e) => set("description", e.target.value)} aria-describedby="job-description-hint" />
          <span id="job-description-hint" className="mt-0.5 block text-xs text-slate-600">{f.descriptionHint}</span>
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          {choice("category", f.category, byLabel(jobCategories, (c) => t.jobs.categories[c], locale), t.jobs.categories)}
          {choice("hours", f.hours, byLabel(jobHours, (h) => t.jobs.hours[h], locale), t.jobs.hours, f.notSaid)}
          {choice("contract", f.contract, byLabel(jobContracts, (c) => t.jobs.contracts[c], locale), t.jobs.contracts, f.notSaid)}
          {choice("welsh", f.welsh, welshLevels, t.jobs.welsh, f.notSaid)}
          {field("location_text", f.where, 160)}
          <label className="block" htmlFor="job-community">
            <span className={fieldLabel}>{f.community}</span>
            <select id="job-community" className={inputClass} value={d.community} onChange={(e) => set("community", e.target.value)}>
              <option value="">{f.chooseCommunity}</option>
              {sorted.map((c) => <option key={c.slug} value={c.slug}>{localName(c, locale)}</option>)}
            </select>
          </label>
        </div>
        <fieldset className="min-w-0">
          <legend className={legend}>{f.payTitle}</legend>
          <p className="text-xs text-slate-600">{f.payHint}</p>
          <div className="mt-2 grid gap-4 sm:grid-cols-3">
            {field("pay_min", f.payFrom, 11, { inputMode: "decimal" })}
            {field("pay_max", f.payTo, 11, { inputMode: "decimal" })}
            {choice("pay_period", f.payPer, payPeriods, t.jobs.periods)}
          </div>
          <div className="mt-4">{field("pay_note", f.payNote, 120)}</div>
        </fieldset>
        <fieldset className="min-w-0">
          <legend className={legend}>{f.applyTitle}</legend>
          <p className="text-xs text-slate-600">{f.applyHint}</p>
          <div className="mt-2 grid gap-4 sm:grid-cols-2">
            {field("apply_url", f.applyUrl, 1000, { type: "url" })}
            {field("apply_email", f.applyEmail, 200, { type: "email" })}
            {field("apply_phone", f.applyPhone, 25, { type: "tel" })}
            {field("closes_on", f.closes, 10, { type: "date", min: ukToday(), max: addDays(ukToday(), maxDays) }, format(f.closesHint, { days: maxDays }))}
          </div>
        </fieldset>
        {savedId && <p className="text-sm text-slate-700">{f.editNote}</p>}
        {problems.length > 0 && (
          <ul role="alert" className="list-disc rounded-md bg-alert-100 p-3 pl-8 text-sm text-alert-700">
            {problems.map((x) => <li key={x}>{x}</li>)}
          </ul>
        )}
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={busy} className="rounded-md bg-teal-600 px-4 py-2 font-semibold text-white hover:bg-teal-700 disabled:opacity-50">{busy ? f.saving : f.save}</button>
          {savedId && <Link href={`${href(locale, "job")}?id=${savedId}`} className="text-sm font-semibold text-teal-700 underline">{f.view}</Link>}
          {savedId && !confirming && <button type="button" className="text-sm font-semibold text-alert-700 underline" onClick={() => setConfirming(true)}>{f.delete}</button>}
          {confirming && (
            <span className="flex flex-wrap items-center gap-2 text-sm">
              {f.confirmDelete}
              <button type="button" disabled={busy} className="rounded-md bg-alert-700 px-3 py-1 font-semibold text-white" onClick={() => void remove()}>{f.confirmYes}</button>
            </span>
          )}
        </div>
      </form>
      <aside className="space-y-2 self-start rounded-xl bg-white p-4 shadow-sm" aria-labelledby="my-jobs">
        <h2 id="my-jobs" className="text-lg font-bold text-sea-900">{f.yours}</h2>
        {mine.length === 0 ? <p className="text-sm text-slate-600">{f.noneYet}</p> : (
          <ul className="space-y-2 text-sm">
            {mine.map((m) => (
              <li key={m.id}>
                <Link href={`${href(locale, "job")}?id=${m.id}`} className="font-semibold text-teal-700 underline [overflow-wrap:anywhere]">{m.title}</Link>
                <span className="block text-slate-600">{t.jobs.states[jobState(m)]} · {format(t.jobs.closes, { date: formatDay(m.closes_on, locale) })}</span>
              </li>
            ))}
          </ul>
        )}
      </aside>
    </div>
  );
}
