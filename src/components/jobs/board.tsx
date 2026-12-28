"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import { DemoBadge, formatDay, localName, useMemberId } from "@/components/marketplace/shared";
import type { CommunityBrief } from "@/lib/events";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { closesText, jobCategories, jobHours, jobSites, payText, scamAdvice, type JobCard, type JobCategory, type JobHours, type JobsPage } from "@/lib/jobs";
import { href } from "@/lib/routes";
import { byLabel, byName } from "@/lib/sort";
import { getSupabase } from "@/lib/supabase/client";

const pageSize = 30;
const tag = "rounded bg-slate-100 px-1.5 py-0.5 text-slate-700";

/**
 * Adzuna's terms: every one of its adverts carries its name, at least 116 by 23 pixels, linked to its site.
 * https://developer.adzuna.com/docs/terms_of_service
 */
function AdzunaLabel({ t }: { t: Dictionary }) {
  return (
    <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-600">
      {t.jobs.jobsBy}
      <a href="https://www.adzuna.co.uk/" target="_blank" rel="noopener noreferrer"
        className="inline-flex h-7 w-[7.5rem] min-w-[116px] items-center justify-center rounded border border-slate-300 bg-white text-base font-bold text-slate-900 underline hover:border-teal-600">
        Adzuna
      </a>
    </p>
  );
}

export function JobRow({ job, t, locale }: { job: JobCard; t: Dictionary; locale: Locale }) {
  const j = t.jobs;
  const pay = payText(job, t);
  const where = job.location_text || (job.community ? localName(job.community, locale) : "");
  const closes = closesText(job.closes_on, t, locale);
  const title = "font-display text-xl font-semibold text-sea-900 underline decoration-transparent underline-offset-2 hover:decoration-current";
  return (
    <li data-job={job.source} className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:p-5">
      <h3 className="[overflow-wrap:anywhere]">
        {job.url ? (
          <a href={job.url} target="_blank" rel="noopener noreferrer nofollow" className={title}>
            {job.title}<span className="sr-only"> ({j.opensOn})</span>
          </a>
        ) : (
          <Link href={`${href(locale, "job")}?id=${job.id}`} className={title}>{job.title}</Link>
        )}
      </h3>
      <p className="text-slate-700 [overflow-wrap:anywhere]">{[job.employer, where].filter(Boolean).join(" · ")}</p>
      {pay && <p className="mt-1 font-semibold text-teal-700">{pay}</p>}
      <p className="mt-2 flex flex-wrap gap-1.5 text-xs font-semibold">
        {job.source === "member" && <span className="rounded bg-sun-300 px-1.5 py-0.5 text-sea-900">{j.postedHere}</span>}
        {job.hours && <span className={tag}>{j.hours[job.hours]}</span>}
        {job.contract && <span className={tag}>{j.contracts[job.contract]}</span>}
        {job.welsh && <span className={tag}>{j.welsh[job.welsh]}</span>}
        {job.origin === "demo" && <DemoBadge t={t} />}
      </p>
      {job.summary && <p className="mt-2 line-clamp-3 text-sm text-slate-600 [overflow-wrap:anywhere]">{job.summary}</p>}
      <p className="mt-2 text-xs text-slate-600">
        {format(j.posted, { date: formatDay(job.posted_at, locale) })}{closes && <> · {closes}</>}
      </p>
      {job.source === "adzuna" && <AdzunaLabel t={t} />}
    </li>
  );
}

export function JobsBoard({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const j = t.jobs;
  const uid = useMemberId(supabase);
  // A link can open the page already filtered: ?category=care, ?hours=part_time, ?community=amlwch, ?q=chef.
  const params = useSearchParams();
  const [typed, setTyped] = useState(() => (params.get("q") ?? "").slice(0, 100));
  const [q, setQ] = useState(typed);
  const [category, setCategory] = useState<JobCategory | "">(jobCategories.find((c) => c === params.get("category")) ?? "");
  const [hours, setHours] = useState<JobHours | "">(jobHours.find((h) => h === params.get("hours")) ?? "");
  const [community, setCommunity] = useState(() => (params.get("community") ?? "").replace(/[^a-z0-9-]/g, "").slice(0, 60));
  const [communities, setCommunities] = useState<CommunityBrief[]>([]);
  const [page, setPage] = useState<JobsPage | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  // Answers to an earlier search are dropped.
  const search = useRef(0);

  useEffect(() => {
    if (!supabase) return;
    void supabase.rpc("community_list").then(({ data }) => setCommunities((data ?? []) as CommunityBrief[]));
  }, [supabase]);

  const ask = (offset: number) => supabase!.rpc("jobs_list", {
    p_q: q.trim() || null, p_category: category || null, p_hours: hours || null, p_community: community || null, p_limit: pageSize, p_offset: offset,
  });

  useEffect(() => {
    if (!supabase) return;
    const mine = ++search.current;
    setPage(null);
    setFailed(false);
    setBusy(false);
    void ask(0).then(({ data, error }) => {
      if (mine !== search.current) return;
      if (error || !data) setFailed(true);
      else setPage(data as JobsPage);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, q, category, hours, community]);

  async function more() {
    if (!page) return;
    const mine = search.current;
    setBusy(true);
    const { data, error } = await ask(page.jobs.length);
    if (mine !== search.current) return;
    setBusy(false);
    if (error || !data) return setFailed(true);
    const next = data as JobsPage;
    const shown = new Set(page.jobs.map((x) => x.id));
    setPage({ ...next, jobs: [...page.jobs, ...next.jobs.filter((x) => !shown.has(x.id))] });
  }

  if (!supabase) return <div className="space-y-6"><Notice tone="info">{j.unavailable}</Notice><JobSites locale={locale} t={t} /></div>;
  if (page && !page.open) return <div className="space-y-6"><Notice tone="info">{j.closed}</Notice><JobSites locale={locale} t={t} /></div>;
  const sorted = byName(communities, locale);
  const filtered = !!(q.trim() || category || hours || community);
  const hasAdzuna = page?.jobs.some((x) => x.source === "adzuna");
  return (
    <div className="space-y-6">
      <form role="search" className="space-y-3 rounded-xl bg-white p-4 shadow-sm" onSubmit={(e) => { e.preventDefault(); setQ(typed); }}>
        <label className="block text-sm font-medium" htmlFor="job-q">{j.search}</label>
        <div className="flex gap-2">
          <input id="job-q" type="search" maxLength={100} className={`${inputClass} !mt-0 min-w-0`} value={typed}
            onChange={(e) => { setTyped(e.target.value); if (!e.target.value) setQ(""); }} />
          <button type="submit" className="rounded-md bg-teal-600 px-4 py-2 font-semibold text-white hover:bg-teal-700">{j.searchButton}</button>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block text-sm font-medium">
            {j.category}
            <select className={inputClass} value={category} onChange={(e) => setCategory(e.target.value as JobCategory | "")}>
              <option value="">{j.allCategories}</option>
              {byLabel(jobCategories, (c) => j.categories[c], locale).map((c) => <option key={c} value={c}>{j.categories[c]}</option>)}
            </select>
          </label>
          <label className="block text-sm font-medium">
            {j.hoursLabel}
            <select className={inputClass} value={hours} onChange={(e) => setHours(e.target.value as JobHours | "")}>
              <option value="">{j.allHours}</option>
              {byLabel(jobHours, (h) => j.hours[h], locale).map((h) => <option key={h} value={h}>{j.hours[h]}</option>)}
            </select>
          </label>
          <label className="block text-sm font-medium">
            {j.community}
            <select className={inputClass} value={community} onChange={(e) => setCommunity(e.target.value)}>
              <option value="">{j.allCommunities}</option>
              {sorted.map((c) => <option key={c.slug} value={c.slug}>{localName(c, locale)}</option>)}
            </select>
          </label>
        </div>
      </form>
      {page?.posting && uid !== undefined && (
        <p className="text-right">
          {uid ? (
            <Link href={href(locale, "jobs/post")} className="inline-block rounded-md bg-teal-600 px-4 py-2 font-semibold text-white hover:bg-teal-700">{j.post}</Link>
          ) : (
            <Link href={href(locale, "account/sign-in")} className="text-sm font-semibold text-teal-700 underline">{j.signInToPost}</Link>
          )}
        </p>
      )}
      {failed && <Notice tone="error">{j.failed}</Notice>}
      {!page ? !failed && <p className="text-slate-600">{j.loading}</p> : page.jobs.length === 0 ? (
        <p role="status" className="rounded-xl bg-white p-4 text-slate-700 shadow-sm">{filtered ? j.noMatch : j.none}</p>
      ) : (
        <section aria-label={j.title} className="space-y-3">
          {hasAdzuna && <p className="text-sm text-slate-600">{j.adzunaNote}</p>}
          <ul className="space-y-3">
            {page.jobs.map((x) => <JobRow key={x.id} job={x} t={t} locale={locale} />)}
          </ul>
          {page.more && (
            <button type="button" disabled={busy} onClick={() => void more()}
              className="w-full rounded-md border border-slate-300 bg-white px-4 py-2 font-semibold text-sea-900 hover:border-teal-600 disabled:opacity-50">
              {busy ? j.loadingMore : j.more}
            </button>
          )}
        </section>
      )}
      <StaySafe t={t} />
      <JobSites locale={locale} t={t} />
    </div>
  );
}

export function StaySafe({ t }: { t: Dictionary }) {
  return (
    <section aria-labelledby="job-safe" className="rounded-xl border-l-8 border-sun-400 bg-white p-4 shadow-sm">
      <h2 id="job-safe" className="text-xl text-sea-900">{t.jobs.scamTitle}</h2>
      <p className="mt-1 text-slate-700">{t.jobs.scam}</p>
      <p className="mt-2 text-sm"><a href={scamAdvice} target="_blank" rel="noopener noreferrer" className="font-semibold text-teal-700 underline">{t.jobs.scamLink}</a></p>
    </section>
  );
}

function JobSites({ locale, t }: { locale: Locale; t: Dictionary }) {
  return (
    <section aria-labelledby="job-sites">
      <h2 id="job-sites" className="text-2xl text-sea-900">{t.jobs.elsewhereTitle}</h2>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2">
        {jobSites.map((s) => (
          <li key={s.key} className="rounded-xl bg-white p-4 shadow-sm">
            <a href={s.url[locale]} target="_blank" rel="noopener noreferrer" className="font-semibold text-teal-700 underline">{t.jobs.elsewhere[s.key].name}</a>
            <p className="text-sm text-slate-600">{t.jobs.elsewhere[s.key].body}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
