"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import { StaySafe } from "@/components/jobs/board";
import { DemoBadge, fieldLabel, localName, useMemberId } from "@/components/marketplace/shared";
import { usePageMeta } from "@/components/use-page-meta";
import { hostOf } from "@/lib/events";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { closesText, jobState, payText, type JobDetail } from "@/lib/jobs";
import { reportReasons, type ReportReason } from "@/lib/marketplace/model";
import { href } from "@/lib/routes";
import { byLabel } from "@/lib/sort";
import { getSupabase } from "@/lib/supabase/client";

const link = "font-semibold text-teal-700 underline [overflow-wrap:anywhere]";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 border-t border-slate-100 py-3 sm:grid-cols-[10rem_1fr]">
      <dt className="font-semibold">{label}</dt>
      <dd className="min-w-0 [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

/** One job posted here. Adzuna's jobs open on Adzuna instead. */
export function JobView({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const id = useSearchParams().get("id");
  const uid = useMemberId(supabase);
  const p = t.jobs.page;
  const [job, setJob] = useState<JobDetail | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);

  // Read again once sign-in is known, so people can see their own job while it waits.
  useEffect(() => {
    if (!supabase || uid === undefined) return;
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return setJob(null);
    void supabase.rpc("job_page", { p_id: id }).then(({ data, error }) => {
      setFailed(!!error);
      if (!error) setJob((data as JobDetail | null) ?? null);
    });
  }, [supabase, id, uid]);

  usePageMeta({ locale, path: "job", param: "id", value: id, title: job && (job.live ? `${job.title}, ${job.employer}` : null), description: job?.description });

  if (!supabase) return <Notice tone="info">{t.jobs.unavailable}</Notice>;
  if (failed) return <Notice tone="error">{t.jobs.failed}</Notice>;
  if (job === undefined) return <p className="text-slate-600">{t.jobs.loading}</p>;
  const back = <Link href={href(locale, "jobs")} className="text-sm font-semibold text-teal-700 underline">← {p.back}</Link>;
  if (job === null) return <div className="space-y-4">{back}<Notice tone="info">{p.notFound}</Notice></div>;

  const state = jobState(job);
  const pay = [payText(job, t), job.pay_note].filter(Boolean).join(" · ");
  const where = [job.location_text, job.community && localName(job.community, locale)].filter((v, i, all) => v && all.indexOf(v) === i).join(", ");
  const type = [job.hours && t.jobs.hours[job.hours], job.contract && t.jobs.contracts[job.contract], t.jobs.categories[job.category]].filter(Boolean).join(" · ");
  return (
    <article className="space-y-4">
      {back}
      {job.mine && (
        <div className="rounded-xl bg-sun-300/40 p-4 text-sm">
          <p>{p.yours} <strong>{t.jobs.states[state]}</strong></p>
          {(state === "awaiting_approval" || state === "draft") && <p className="mt-1">{p.pending}</p>}
          {state === "ended" && <p className="mt-1">{p.ended}</p>}
          {job.moderation_note && <p className="mt-1">{format(p.note, { note: job.moderation_note })}</p>}
          {state !== "removed" && <Link href={`${href(locale, "jobs/post")}?id=${job.id}`} className={`mt-2 inline-block ${link}`}>{p.edit}</Link>}
        </div>
      )}
      <div className="rounded-xl bg-white p-5 shadow-sm sm:p-6">
        {job.origin === "demo" && <DemoBadge t={t} />}
        <h1 className="text-3xl font-bold text-sea-900 [overflow-wrap:anywhere]">{job.title}</h1>
        <p className="mt-1 text-lg text-slate-700 [overflow-wrap:anywhere]">{job.employer}</p>
        <p className="mt-4 whitespace-pre-line text-slate-800 [overflow-wrap:anywhere]">{job.description}</p>
        <dl className="mt-5">
          {pay && <Row label={p.pay}>{pay}</Row>}
          {where && <Row label={p.where}>{where}</Row>}
          <Row label={p.type}>{type}</Row>
          {job.welsh && <Row label={p.welsh}>{t.jobs.welsh[job.welsh]}</Row>}
          <Row label={p.closing}>{closesText(job.closes_on, t, locale)}</Row>
          <Row label={p.apply}>
            <ul className="space-y-1">
              {job.apply_url && <li><a href={job.apply_url} target="_blank" rel="noopener noreferrer nofollow" className={link}>{p.applyOnline}</a> <span className="text-sm text-slate-600">({hostOf(job.apply_url)})</span></li>}
              {job.apply_email && <li>{p.email}: <a href={`mailto:${job.apply_email}?subject=${encodeURIComponent(job.title)}`} className={link}>{job.apply_email}</a></li>}
              {job.apply_phone && <li>{p.phone}: <a href={`tel:${job.apply_phone.replace(/[^0-9+]/g, "")}`} className={link}>{job.apply_phone}</a></li>}
            </ul>
          </Row>
        </dl>
        <p className="mt-3 text-sm text-slate-600">{p.checkNote}</p>
      </div>
      <StaySafe t={t} />
      {uid && !job.mine && job.live && <ReportJob id={job.id} locale={locale} t={t} />}
    </article>
  );
}

function ReportJob({ id, locale, t }: { id: string; locale: Locale; t: Dictionary }) {
  const supabase = getSupabase()!;
  const d = t.market.detail;
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason>("scam");
  const [details, setDetails] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (sent) return <p role="status" className="rounded-lg bg-teal-100 p-3 text-sm text-teal-800">{t.jobs.page.reportSent}</p>;
  if (!open) return <button type="button" className="text-sm text-slate-600 underline" onClick={() => setOpen(true)}>{t.jobs.page.report}</button>;
  return (
    <form className="space-y-2 rounded-xl bg-white p-5 shadow-sm" onSubmit={async (e) => {
      e.preventDefault();
      const { error: problem } = await supabase.rpc("job_report", { p_job: id, p_reason: reason, p_details: details.trim() || null });
      if (problem) setError(problem.message);
      else setSent(true);
    }}>
      <label className={fieldLabel}>
        {d.reportReason}
        <select value={reason} onChange={(e) => setReason(e.target.value as ReportReason)} className={inputClass}>
          {byLabel(reportReasons, (r) => t.market.reportReasons[r], locale).map((r) => <option key={r} value={r}>{t.market.reportReasons[r]}</option>)}
        </select>
      </label>
      <label className={fieldLabel}>
        {d.reportDetails}
        <textarea value={details} onChange={(e) => setDetails(e.target.value)} maxLength={2000} rows={3} className={inputClass} />
      </label>
      <button type="submit" className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold">{d.reportSend}</button>
      {error && <p role="alert" className="text-sm text-alert-700">{error}</p>}
    </form>
  );
}
