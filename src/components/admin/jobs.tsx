"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { AdminTools } from "@/components/admin/admin-tools";
import { buttonPrimary, buttonSecondary, card, formatDate, ReasonField, useFeedback } from "@/components/admin/ui";
import { formatDay } from "@/components/marketplace/shared";
import { isValidReason } from "@/lib/admin/access";
import { publicEnv } from "@/lib/env";
import type { EventModeration } from "@/lib/events";
import { format, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";

interface Read { status: "ok" | "partial"; kept: number; added: number; closed: number; elsewhere: number }
interface Status {
  scheduling_available: boolean;
  enabled: boolean;
  open: boolean;
  every_hours: number;
  read_at: string | null;
  last_status: "ok" | "partial" | "no_key" | "error" | null;
  last_error: string | null;
  last_result: Read | null;
  live_member: number;
  live_adzuna: number;
  waiting: number;
}
interface Row {
  id: string;
  source: "member" | "adzuna";
  title: string;
  employer: string | null;
  location_text: string | null;
  closes_on: string | null;
  posted_at: string;
  moderation: EventModeration;
  live: boolean;
  url: string | null;
}

const functionUrl = () => `${(publicEnv.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "")}/functions/v1/fetch-jobs`;
const link = "font-semibold text-teal-700 underline";

/** Administrator tools for the jobs board. */
export function AdminJobs() {
  const { t } = useAdmin();
  const [round, setRound] = useState(0);
  return (
    <>
      <p className="mb-3 max-w-prose text-sm text-slate-600">{t.jobs.admin.intro}</p>
      <AdminTools section="jobs" panels={{ list: <Jobs round={round} />, feed: <Feed onChanged={() => setRound((n) => n + 1)} /> }} />
    </>
  );
}

function Feed({ onChanged }: { onChanged: () => void }) {
  const { supabase, t, locale } = useAdmin();
  const a = t.jobs.admin;
  const feedback = useFeedback(t);
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState<"fetch" | "switch" | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_jobs_status");
    if (error) return feedback.fail(error);
    setStatus(data as Status);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => void load(), [load]);

  async function toggle(on: boolean) {
    setBusy("switch");
    feedback.clear();
    const { data, error } = await supabase.rpc("admin_set_job_feed", { p_enabled: on, p_function_url: on ? functionUrl() : null });
    setBusy(null);
    if (error) return feedback.fail(error);
    setStatus(data as Status);
    feedback.ok(on ? a.turnedOn : a.turnedOff);
    onChanged();
  }

  async function fetchNow() {
    setBusy("fetch");
    feedback.clear();
    const { data, error } = await supabase.functions.invoke("fetch-jobs", { body: {} });
    setBusy(null);
    if (error) return feedback.fail(new Error(a.unreachable));
    const r = data as Partial<Read> & { status: string; error?: string };
    if (r.status === "ok" || r.status === "partial") feedback.ok(format(a.result, { added: r.added ?? 0, closed: r.closed ?? 0, elsewhere: r.elsewhere ?? 0 }));
    await load();
    onChanged();
  }

  if (!status) return feedback.node ?? <p className="text-slate-600">{t.admin.common.loading}</p>;
  return (
    <section className={card} aria-labelledby="job-feed-heading" data-job-feed={status.last_status ?? "never"}>
      <h2 id="job-feed-heading" className="text-lg font-bold text-sea-900">{a.feedTitle}</h2>
      <div className="mt-2 space-y-2 text-sm text-slate-700">
        <p>{!status.scheduling_available ? a.noSchedule : status.enabled ? format(a.on, { hours: status.every_hours }) : a.off}</p>
        {status.last_status === "no_key" && <p className="rounded-md bg-sun-300/40 p-3 [overflow-wrap:anywhere]">{a.noKey}</p>}
        {status.last_status === "error" && <p className="rounded-md bg-alert-100 p-2 text-alert-700">{format(a.error, { error: status.last_error ?? "" })}</p>}
        {status.last_status === "partial" && <p>{a.partial}</p>}
        <p>
          {status.read_at ? format(a.lastRead, { date: formatDate(status.read_at, locale) }) : a.never}
          {status.last_result && <> · {format(a.result, { added: status.last_result.added, closed: status.last_result.closed, elsewhere: status.last_result.elsewhere })}</>}
        </p>
        <p>{format(a.liveCounts, { adzuna: status.live_adzuna, member: status.live_member })}</p>
        {!status.open && <p className="text-alert-700">{a.moduleOff}</p>}
        <p className="flex flex-wrap gap-x-4 gap-y-1">
          {status.waiting > 0 && <span>{format(a.waiting, { count: status.waiting })} · <Link href={`${href(locale as Locale, "admin/moderation")}#queue`} className={link}>{a.openQueue}</Link></span>}
          <Link href={href(locale as Locale, "admin/settings")} className={link}>{a.settings}</Link>
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          <button type="button" className={buttonPrimary} disabled={busy !== null} onClick={() => void fetchNow()}>{busy === "fetch" ? a.fetching : a.fetch}</button>
          {status.scheduling_available && (
            <button type="button" className={buttonSecondary} disabled={busy !== null} onClick={() => void toggle(!status.enabled)}>{status.enabled ? a.turnOff : a.turnOn}</button>
          )}
        </div>
      </div>
      {feedback.node}
    </section>
  );
}

function Jobs({ round }: { round: number }) {
  const { supabase, t } = useAdmin();
  const a = t.jobs.admin;
  const feedback = useFeedback(t);
  const [source, setSource] = useState<"all" | "member" | "adzuna">("all");
  const [rows, setRows] = useState<Row[] | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_jobs", { p_source: source === "all" ? null : source });
    if (error) return feedback.fail(error);
    setRows((data ?? []) as Row[]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, source]);
  useEffect(() => void load(), [load, round]);

  return (
    <section aria-labelledby="job-list-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="job-list-heading" className="text-lg font-bold text-sea-900">{a.listTitle}</h2>
        <label className="flex items-center gap-2 text-sm">
          {a.show}
          <select value={source} onChange={(e) => setSource(e.target.value as typeof source)} className="rounded border border-slate-300 bg-white px-2 py-1">
            {(["all", "member", "adzuna"] as const).map((s) => <option key={s} value={s}>{a.sources[s]}</option>)}
          </select>
        </label>
      </div>
      {feedback.node}
      {rows && rows.length === 0 && <p className="mt-3 text-slate-600">{a.empty}</p>}
      <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white empty:hidden">
        {rows?.map((r) => <JobLine key={r.id} row={r} onDone={async () => { feedback.ok(t.admin.common.saved); await load(); }} />)}
      </ul>
    </section>
  );
}

function JobLine({ row, onDone }: { row: Row; onDone: () => Promise<void> }) {
  const { supabase, t, locale } = useAdmin();
  const a = t.jobs.admin;
  const removed = row.moderation === "removed";
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const feedback = useFeedback(t);

  async function change() {
    setBusy(true);
    const { error } = await supabase.rpc("moderation_set_job", { p_id: row.id, p_remove: !removed, p_reason: note });
    setBusy(false);
    if (error) return feedback.fail(error);
    setAsking(false);
    setNote("");
    await onDone();
  }

  const state = row.live ? null : row.moderation === "published" ? a.hidden : t.jobs.states[row.moderation];
  return (
    <li className="p-4 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="min-w-0 [overflow-wrap:anywhere]">
          <span className="font-semibold">{row.title}</span>
          <span className="text-slate-600"> · {[row.employer, row.location_text, a.sources[row.source]].filter(Boolean).join(" · ")}</span>
          {state && <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-semibold text-slate-700">{state}</span>}
        </p>
        <p className="flex gap-3">
          {row.url
            ? <a href={row.url} target="_blank" rel="noopener noreferrer nofollow" className={link}>{a.open}</a>
            : <Link href={`${href(locale as Locale, "job")}?id=${row.id}`} className={link}>{a.open}</Link>}
          <button type="button" aria-expanded={asking} className={link} onClick={() => setAsking(!asking)}>{removed ? a.restore : a.remove}</button>
        </p>
      </div>
      <p className="text-xs text-slate-600">
        {format(t.jobs.posted, { date: formatDay(row.posted_at, locale as Locale) })}
        {row.closes_on && <> · {format(t.jobs.closes, { date: formatDay(row.closes_on, locale as Locale) })}</>}
      </p>
      {asking && (
        <div className="mt-2 max-w-md space-y-2">
          <ReasonField t={t} id={`job-${row.id}`} value={note} onChange={setNote} />
          <button type="button" className={buttonSecondary} disabled={busy || !isValidReason(note)} onClick={() => void change()}>{removed ? a.restore : a.remove}</button>
        </div>
      )}
      {feedback.node}
    </li>
  );
}
