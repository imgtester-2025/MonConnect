"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { AdminTools } from "@/components/admin/admin-tools";
import { EventPosters } from "@/components/admin/event-posters";
import { AdminMagazine } from "@/components/admin/magazine";
import { WaitingPictures } from "@/components/admin/waiting-pictures";
import { buttonPrimary, buttonSecondary, card, formatDate, ReasonField, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { localName } from "@/components/marketplace/shared";
import { isValidReason } from "@/lib/admin/access";
import { publicEnv } from "@/lib/env";
import { eventCategories, formatEventWhen, pick, sourceName, ukLocalToIso, type Bilingual, type CommunityBrief, type EventCategory, type EventOccurrence } from "@/lib/events";
import { format, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { byLabel, byName } from "@/lib/sort";

type Content = "news" | "alerts" | "events";
interface Source {
  id: string;
  name: string;
  kind: "rss" | "ical" | "page";
  permission: "open" | "needed" | "granted";
  permission_note: string | null;
  url: string;
  content: Content;
  publish_mode: "auto" | "review";
  active: boolean;
  last_fetched_at: string | null;
  last_status: "ok" | "not_modified" | "error" | null;
  last_error: string | null;
  last_item_count: number | null;
  consecutive_failures: number;
  fetch_every_minutes: number;
}
interface Status {
  scheduling_available: boolean;
  enabled: boolean;
  module_on: boolean;
  pending_review: number;
  last_run: string | null;
}
interface Run {
  id: number;
  source_id: string;
  trigger: "schedule" | "admin";
  status: "ok" | "not_modified" | "error";
  added: number;
  updated: number;
  held: number;
  skipped: number;
  error: string | null;
  created_at: string;
}
interface FetchResult {
  source: string;
  status?: string;
  error?: string;
  added?: number;
  updated?: number;
  held?: number;
  skipped?: number;
  gone?: number;
}

const functionUrl = () => (publicEnv.NEXT_PUBLIC_SUPABASE_URL ? `${publicEnv.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "")}/functions/v1/fetch-feeds` : "");

/** Administrator tools for Island Updates and What's On. */
export function AdminNews() {
  const { t } = useAdmin();
  const [sources, setSources] = useState<Source[]>([]);
  const [tick, setTick] = useState(0);
  const refresh = () => setTick((n) => n + 1);
  return (
    <>
      <p className="mb-3 max-w-prose text-sm text-slate-600">{t.admin.news.intro}</p>
      <AdminTools section="news" panels={{
        events: <WaitingEvents tick={tick} onChanged={refresh} />,
        notices: <Notices />,
        live: <LiveItems tick={tick} />,
        upcoming: <Events />,
        posters: <><WaitingPictures tick={tick} onChanged={refresh} /><EventPosters tick={tick} /></>,
        magazine: <AdminMagazine />,
        feeds: <><Sources onLoaded={setSources} tick={tick} onChanged={refresh} /><Runs sources={sources} tick={tick} /></>,
        schedule: <Schedule tick={tick} />,
      }} />
    </>
  );
}

function Schedule({ tick }: { tick: number }) {
  const { supabase, t, locale } = useAdmin();
  const a = t.admin.news;
  const feedback = useFeedback(t);
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_feed_status");
    if (error) return feedback.fail(error);
    setStatus(data as Status);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => {
    void load();
  }, [load, tick]);

  async function toggle(on: boolean) {
    setBusy(true);
    feedback.clear();
    const { data, error } = await supabase.rpc("admin_set_feed_schedule", { p_enabled: on, p_function_url: on ? functionUrl() : null });
    setBusy(false);
    if (error) return feedback.fail(error);
    setStatus(data as Status);
    feedback.ok(on ? a.turnedOn : a.turnedOff);
  }

  return (
    <section className={card} aria-labelledby="schedule-heading">
      <h2 id="schedule-heading" className="text-lg font-bold text-sea-900">{a.scheduleTitle}</h2>
      {status && (
        <div className="mt-2 space-y-2 text-sm text-slate-700">
          <p data-schedule={status.enabled ? "on" : "off"}>
            {!status.scheduling_available ? a.scheduleUnavailable : status.enabled ? a.scheduleOn : a.scheduleOff}
          </p>
          {status.enabled && !status.module_on && <p className="text-alert-700">{a.moduleOff}</p>}
          {status.last_run && <p>{format(a.lastRun, { date: formatDate(status.last_run, locale) })}</p>}
          {status.pending_review > 0 && (
            <p>
              {format(a.pending, { count: status.pending_review })} ·{" "}
              <Link href={href(locale as Locale, "admin/moderation")} className="font-semibold text-teal-700 underline">{a.openQueue}</Link>
            </p>
          )}
          {status.scheduling_available && (
            <button type="button" className={status.enabled ? buttonSecondary : buttonPrimary} disabled={busy} onClick={() => toggle(!status.enabled)}>
              {status.enabled ? a.turnOff : a.turnOn}
            </button>
          )}
        </div>
      )}
      {feedback.node}
    </section>
  );
}

function Sources({ onLoaded, tick, onChanged }: { onLoaded: (s: Source[]) => void; tick: number; onChanged: () => void }) {
  const { supabase, t, locale } = useAdmin();
  const a = t.admin.news;
  const feedback = useFeedback(t);
  const [rows, setRows] = useState<Source[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [lines, setLines] = useState<string[]>([]);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("feed_sources")
      .select("id, name, permission, permission_note, kind, url, content, publish_mode, active, last_fetched_at, last_status, last_error, last_item_count, consecutive_failures, fetch_every_minutes")
      .order("content").order("name");
    if (error) return feedback.fail(error);
    setRows(data as Source[]);
    onLoaded(data as Source[]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => {
    void load();
  }, [load, tick]);

  async function fetchNow(source: Source | null) {
    setBusy(source?.id ?? "all");
    feedback.clear();
    setLines([]);
    const { data, error } = await supabase.functions.invoke("fetch-feeds", { body: source ? { source: source.id } : {} });
    setBusy(null);
    if (error) {
      const status = (error as { context?: { status?: number } }).context?.status;
      return status === undefined || status === 404 ? feedback.ok(a.fetchUnavailable) : feedback.fail(error);
    }
    const names = new Map((rows ?? []).map((r) => [r.id, r.name]));
    setLines(((data as { results: FetchResult[] }).results ?? []).map((r) => {
      const name = names.get(r.source) ?? "";
      if (r.status === "error") return format(a.fetchFailed, { name, error: r.error ?? "" });
      if (r.status === "not_modified") return format(a.fetchNotModified, { name });
      return format(a.fetchResult, { name, added: r.added ?? 0, updated: r.updated ?? 0, held: r.held ?? 0, skipped: r.skipped ?? 0 }) + (r.gone ? ` ${format(a.fetchGone, { count: r.gone })}` : "");
    }));
    onChanged();
  }

  async function update(id: string, patch: Partial<Source>) {
    const { error } = await supabase.from("feed_sources").update({ ...patch, ...(patch.active ? { consecutive_failures: 0 } : {}) }).eq("id", id);
    if (error) return feedback.fail(error);
    feedback.ok(a.saved);
    void load();
  }

  async function remove(id: string) {
    const { error } = await supabase.from("feed_sources").delete().eq("id", id);
    if (error) return feedback.fail(error);
    feedback.ok(a.removed);
    void load();
  }

  return (
    <section className={card} aria-labelledby="sources-heading">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="sources-heading" className="text-lg font-bold text-sea-900">{a.sourcesTitle}</h2>
        <button type="button" className={buttonPrimary} disabled={busy !== null} onClick={() => fetchNow(null)}>
          {busy === "all" ? a.fetching : a.fetchDue}
        </button>
      </div>
      <p className="mt-1 text-sm text-slate-700">{a.sourcesIntro}</p>
      {feedback.node}
      {lines.length > 0 && <ul className="mt-3 list-disc space-y-1 pl-5 text-sm" data-fetch-results>{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
      {rows && rows.length === 0 && <p className="mt-3 text-slate-600">{a.noSources}</p>}
      <ul className="mt-3 divide-y divide-slate-100">
        {rows?.map((s) => (
          <li key={s.id} className="py-3" data-source={s.name}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-semibold">
                {s.name} <span className="text-sm font-normal text-slate-600">· {a.content[s.content]}</span>
              </p>
              <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${s.permission === "needed" ? "bg-amber-100 text-amber-900" : !s.active ? "bg-slate-100 text-slate-700" : s.last_status === "error" ? "bg-alert-100 text-alert-700" : "bg-teal-100 text-teal-800"}`}>
                {s.permission === "needed" ? a.needsPermission : !s.active ? a.paused : s.last_status ? a.statuses[s.last_status] : a.never}
              </span>
            </div>
            <p className="break-all text-xs text-slate-500">{s.url}</p>
            <p className="mt-1 text-sm text-slate-600">
              {s.last_fetched_at ? format(a.lastFetched, { date: formatDate(s.last_fetched_at, locale) }) : a.never}
              {s.last_item_count !== null && <> · {format(a.items, { count: s.last_item_count })}</>}
              {s.consecutive_failures > 0 && <> · {format(a.failures, { count: s.consecutive_failures })}</>}
            </p>
            {s.last_error && <p className="text-sm text-alert-700">{s.last_error}</p>}
            {s.permission === "granted" && s.permission_note && <p className="text-sm text-slate-600">{format(a.permissionGiven, { note: s.permission_note })}</p>}
            {s.permission === "needed" && <Permission id={s.id} name={s.name} onSave={(note) => update(s.id, { permission: "granted", permission_note: note, active: true })} />}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button type="button" className={buttonSecondary} disabled={busy !== null || !s.active} onClick={() => fetchNow(s)}>
                {busy === s.id ? a.fetching : a.fetchOne}
              </button>
              {s.permission !== "needed" && <button type="button" className={buttonSecondary} onClick={() => update(s.id, { active: !s.active })}>{s.active ? a.pause : a.activate}</button>}
              <label className="text-sm">
                <span className="sr-only">{a.mode}</span>
                <select className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm" value={s.publish_mode}
                  onChange={(e) => update(s.id, { publish_mode: e.target.value as Source["publish_mode"] })}>
                  <option value="auto">{a.modes.auto}</option>
                  <option value="review">{a.modes.review}</option>
                </select>
              </label>
              <button type="button" className="text-sm font-semibold text-alert-700 underline" onClick={() => remove(s.id)}>{a.remove}</button>
            </div>
          </li>
        ))}
      </ul>
      <AddSource onAdded={() => void load()} />
    </section>
  );
}

/** A source that needs its organiser's yes stays off until an administrator records who gave it. */
function Permission({ id, name, onSave }: { id: string; name: string; onSave: (note: string) => void }) {
  const { t } = useAdmin();
  const a = t.admin.news;
  const [note, setNote] = useState("");
  return (
    <div className="mt-2 rounded-md bg-amber-50 p-3 text-sm">
      <p className="text-slate-800">{format(a.permissionIntro, { name })}</p>
      <label className="mt-2 block font-medium" htmlFor={`permission-${id}`}>{a.permissionNote}</label>
      <input id={`permission-${id}`} className={inputClass} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      <button type="button" className={`${buttonPrimary} mt-2`} disabled={note.trim().length < 5} onClick={() => onSave(note.trim())}>{a.permissionSave}</button>
    </div>
  );
}

interface WaitingEvent extends Bilingual {
  id: string;
  starts_at: string;
  ends_at: string | null;
  all_day: boolean;
  venue_name: string | null;
  source_name: string | null;
  source_url: string | null;
}
const waitingPage = 25;

/** Events found by feeds that wait for an administrator: tick the ones to add, all in one go. */
function WaitingEvents({ tick, onChanged }: { tick: number; onChanged: () => void }) {
  const { supabase, t, locale } = useAdmin();
  const a = t.admin.news;
  const feedback = useFeedback(t);
  const [rows, setRows] = useState<WaitingEvent[]>([]);
  const [total, setTotal] = useState(0);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, count, error } = await supabase.from("events")
      .select("id, title_en, title_cy, starts_at, ends_at, all_day, venue_name, source_name, source_url", { count: "exact" })
      .eq("moderation", "awaiting_approval").is("submitted_by", null).order("starts_at").order("id").limit(waitingPage);
    if (error) return feedback.fail(error);
    const list = (data ?? []) as WaitingEvent[];
    setRows(list);
    setTotal(count ?? list.length);
    setPicked(new Set(list.map((e) => e.id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => {
    void load();
  }, [load, tick]);

  async function decide(add: boolean) {
    setBusy(true);
    feedback.clear();
    const ids = [...picked];
    const { error } = await supabase.rpc("admin_decide_events", { p_add: add ? ids : [], p_leave: add ? [] : ids });
    setBusy(false);
    if (error) return feedback.fail(error);
    feedback.ok(format(add ? a.waitingAdded : a.waitingLeft, { count: ids.length }));
    onChanged();
  }
  const toggle = (id: string) => setPicked((old) => {
    const next = new Set(old);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  return (
    <section className={card} aria-labelledby="waiting-heading">
      <h2 id="waiting-heading" className="text-lg font-bold text-sea-900">{a.waitingTitle}</h2>
      {feedback.node}
      {rows.length === 0 ? <p className="mt-2 text-sm text-slate-600">{a.waitingNone}</p> : (
        <>
          <p className="mt-1 text-sm text-slate-700">{format(a.waitingIntro, { shown: rows.length, total })}</p>
          <ul className="mt-3 divide-y divide-slate-100" data-waiting-events>
            {rows.map((e) => (
              <li key={e.id} className="flex items-start gap-3 py-2">
                <input id={`waiting-${e.id}`} type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={picked.has(e.id)} onChange={() => toggle(e.id)} />
                <div className="min-w-0 text-sm">
                  <label htmlFor={`waiting-${e.id}`} className="font-semibold text-sea-900">{pick(e, "title", locale as Locale)}</label>
                  <p className="text-slate-600">{[formatEventWhen(e.starts_at, e.ends_at, e.all_day, locale as Locale), e.venue_name].filter(Boolean).join(" · ")}</p>
                  {e.source_url && <a href={e.source_url} target="_blank" rel="noopener noreferrer nofollow" className="text-teal-700 underline">{format(a.fromFeed, { source: e.source_name ?? "" })}</a>}
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={buttonPrimary} disabled={busy || picked.size === 0} onClick={() => decide(true)}>{format(a.waitingAdd, { count: picked.size })}</button>
            <button type="button" className={buttonSecondary} disabled={busy || picked.size === 0} onClick={() => decide(false)}>{a.waitingLeave}</button>
          </div>
        </>
      )}
    </section>
  );
}

function AddSource({ onAdded }: { onAdded: () => void }) {
  const { supabase, t, locale } = useAdmin();
  const a = t.admin.news;
  const feedback = useFeedback(t);
  const blank = { name: "", url: "", content: "news" as Content, publish_mode: "review", excerpt_chars: 200, require_local_match: false, locale: "en", default_category: "community" as EventCategory, fetch_every_minutes: 60, homepage_alerts: false, licence: "", page: false, permission_note: "" };
  const [f, setF] = useState(blank);
  const set = <K extends keyof typeof blank>(k: K, v: (typeof blank)[K]) => setF((p) => ({ ...p, [k]: v }));

  async function add() {
    feedback.clear();
    const { page, permission_note, ...rest } = f;
    const isPage = f.content === "events" && page;
    const { error } = await supabase.from("feed_sources").insert({
      ...rest, name: f.name.trim(), url: f.url.trim(), kind: isPage ? "page" : f.content === "events" ? "ical" : "rss",
      ...(isPage ? { reader: "schema", permission: "granted", permission_note: permission_note.trim() } : {}), licence: f.licence.trim() || null,
      homepage_alerts: f.content === "alerts" && f.homepage_alerts,
    });
    if (error) return feedback.fail(error);
    feedback.ok(a.added);
    setF(blank);
    onAdded();
  }

  const label = "block text-sm font-medium";
  return (
    <details className="mt-4 rounded-lg bg-slate-50 p-3">
      <summary className="cursor-pointer font-semibold text-sea-900">{a.addTitle}</summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className={label}>{a.name}<input className={inputClass} maxLength={120} value={f.name} onChange={(e) => set("name", e.target.value)} /></label>
        <label className={label}>{a.url}<input className={inputClass} type="url" value={f.url} onChange={(e) => set("url", e.target.value)} /></label>
        <label className={label}>{a.contentLabel}
          <select className={inputClass} value={f.content} onChange={(e) => set("content", e.target.value as Content)}>
            {byLabel(["news", "alerts", "events"] as Content[], (c) => a.content[c], locale).map((c) => <option key={c} value={c}>{a.content[c]}</option>)}
          </select>
        </label>
        <label className={label}>{a.mode}
          <select className={inputClass} value={f.publish_mode} onChange={(e) => set("publish_mode", e.target.value)}>
            <option value="review">{a.modes.review}</option>
            <option value="auto">{a.modes.auto}</option>
          </select>
        </label>
        <label className={label}>{a.excerpt}<input className={inputClass} type="number" min={0} max={400} value={f.excerpt_chars} onChange={(e) => set("excerpt_chars", Number(e.target.value))} /></label>
        <label className={label}>{a.every}<input className={inputClass} type="number" min={15} max={1440} value={f.fetch_every_minutes} onChange={(e) => set("fetch_every_minutes", Number(e.target.value))} /></label>
        <label className={label}>{a.language}
          <select className={inputClass} value={f.locale} onChange={(e) => set("locale", e.target.value)}>
            <option value="en">{a.languages.en}</option>
            <option value="cy">{a.languages.cy}</option>
          </select>
        </label>
        {f.content === "events" && (
          <label className={label}>{a.kind}
            <select className={inputClass} value={f.page ? "page" : "ical"} onChange={(e) => set("page", e.target.value === "page")}>
              <option value="ical">{a.kinds.ical}</option>
              <option value="page">{a.kinds.page}</option>
            </select>
          </label>
        )}
        {f.content === "events" && f.page && (
          <label className={label}>{a.permissionNote}<input className={inputClass} maxLength={500} value={f.permission_note} onChange={(e) => set("permission_note", e.target.value)} /></label>
        )}
        {f.content === "events" && (
          <label className={label}>{a.category}
            <select className={inputClass} value={f.default_category} onChange={(e) => set("default_category", e.target.value as EventCategory)}>
              {byLabel(eventCategories, (c) => t.news.categories[c], locale).map((c) => <option key={c} value={c}>{t.news.categories[c]}</option>)}
            </select>
          </label>
        )}
        <label className={label}>{a.licence}<input className={inputClass} maxLength={300} value={f.licence} onChange={(e) => set("licence", e.target.value)} /></label>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" className="h-4 w-4" checked={f.require_local_match} onChange={(e) => set("require_local_match", e.target.checked)} />{a.localOnly}
        </label>
        {f.content === "alerts" && (
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" className="h-4 w-4" checked={f.homepage_alerts} onChange={(e) => set("homepage_alerts", e.target.checked)} />{a.homepage}
          </label>
        )}
      </div>
      <button type="button" className={`${buttonPrimary} mt-3`} disabled={f.name.trim().length < 2 || !/^https:\/\/\S+$/.test(f.url.trim()) || (f.content === "events" && f.page && f.permission_note.trim().length < 5)} onClick={add}>{a.add}</button>
      {feedback.node}
    </details>
  );
}

function Runs({ sources, tick }: { sources: Source[]; tick: number }) {
  const { supabase, t, locale } = useAdmin();
  const a = t.admin.news;
  const [runs, setRuns] = useState<Run[]>([]);
  useEffect(() => {
    void supabase.from("feed_runs").select("*").order("created_at", { ascending: false }).limit(20).then(({ data }) => setRuns((data ?? []) as Run[]));
  }, [supabase, tick]);
  const names = new Map(sources.map((s) => [s.id, s.name]));
  return (
    <section className={card} aria-labelledby="runs-heading">
      <h2 id="runs-heading" className="text-lg font-bold text-sea-900">{a.runsTitle}</h2>
      {runs.length === 0 ? <p className="mt-2 text-sm text-slate-600">{a.noRuns}</p> : (
        <ul className="mt-2 space-y-1 text-sm">
          {runs.map((r) => (
            <li key={r.id} className={r.status === "error" ? "text-alert-700" : "text-slate-700"}>
              {format(a.runLine, { date: formatDate(r.created_at, locale), name: names.get(r.source_id) ?? "", status: `${a.statuses[r.status]} (${a.triggers[r.trigger]})`, added: r.added, updated: r.updated, held: r.held, skipped: r.skipped })}
              {r.error && <> · {r.error}</>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Notices() {
  const { supabase, t, locale } = useAdmin();
  const a = t.admin.news;
  const feedback = useFeedback(t);
  const blank = { kind: "announcement", title_en: "", title_cy: "", summary_en: "", summary_cy: "", body_en: "", body_cy: "", link_url: "", priority: 0, homepage_alert: false, starts: "", ends: "", community: "" };
  const [f, setF] = useState(blank);
  const [communities, setCommunities] = useState<(CommunityBrief & { id?: string })[]>([]);
  const set = <K extends keyof typeof blank>(k: K, v: (typeof blank)[K]) => setF((p) => ({ ...p, [k]: v }));
  useEffect(() => {
    void supabase.from("communities").select("id, slug, name_en, name_cy").order("name_en").then(({ data }) => setCommunities((data ?? []) as CommunityBrief[]));
  }, [supabase]);

  async function publish() {
    feedback.clear();
    if (f.title_en.trim().length < 3 && f.title_cy.trim().length < 3) return feedback.ok(a.needTitle);
    const n = (v: string) => v.trim() || null;
    const { error } = await supabase.from("community_updates").insert({
      kind: f.kind, title_en: n(f.title_en), title_cy: n(f.title_cy), summary_en: n(f.summary_en), summary_cy: n(f.summary_cy),
      body_en: n(f.body_en), body_cy: n(f.body_cy), link_url: n(f.link_url), priority: f.priority, homepage_alert: f.homepage_alert,
      published_at: ukLocalToIso(f.starts) ?? new Date().toISOString(), ends_at: f.ends ? ukLocalToIso(f.ends) : null,
      community_id: f.community || null, status: "published", source_name: t.meta.siteName,
    });
    if (error) return feedback.fail(error);
    feedback.ok(a.published);
    setF(blank);
  }

  const label = "block text-sm font-medium";
  return (
    <section className={card} aria-labelledby="notices-heading">
      <h2 id="notices-heading" className="text-lg font-bold text-sea-900">{a.noticesTitle}</h2>
      <p className="mt-1 text-sm text-slate-700">{a.noticesIntro}</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className={label}>{a.noticeKind}
          <select className={inputClass} value={f.kind} onChange={(e) => set("kind", e.target.value)}>
            <option value="announcement">{a.noticeKinds.announcement}</option>
            <option value="alert">{a.noticeKinds.alert}</option>
          </select>
        </label>
        <label className={label}>{a.priority}
          <select className={inputClass} value={f.priority} onChange={(e) => set("priority", Number(e.target.value))}>
            {([0, 1, 2] as const).map((p) => <option key={p} value={p}>{a.priorities[String(p) as "0" | "1" | "2"]}</option>)}
          </select>
        </label>
        <label className={label}>{a.titleEn}<input className={inputClass} maxLength={200} value={f.title_en} onChange={(e) => set("title_en", e.target.value)} /></label>
        <label className={label}>{a.titleCy}<input className={inputClass} maxLength={200} value={f.title_cy} onChange={(e) => set("title_cy", e.target.value)} lang="cy" /></label>
        <label className={label}>{a.summaryEn}<textarea className={inputClass} rows={2} maxLength={600} value={f.summary_en} onChange={(e) => set("summary_en", e.target.value)} /></label>
        <label className={label}>{a.summaryCy}<textarea className={inputClass} rows={2} maxLength={600} value={f.summary_cy} onChange={(e) => set("summary_cy", e.target.value)} lang="cy" /></label>
        <label className={label}>{a.bodyEn}<textarea className={inputClass} rows={3} maxLength={5000} value={f.body_en} onChange={(e) => set("body_en", e.target.value)} /></label>
        <label className={label}>{a.bodyCy}<textarea className={inputClass} rows={3} maxLength={5000} value={f.body_cy} onChange={(e) => set("body_cy", e.target.value)} lang="cy" /></label>
        <label className={label}>{a.link}<input className={inputClass} type="url" value={f.link_url} onChange={(e) => set("link_url", e.target.value)} /></label>
        <label className={label}>{a.community}
          <select className={inputClass} value={f.community} onChange={(e) => set("community", e.target.value)}>
            <option value="">{a.allIsland}</option>
            {byName(communities, locale as Locale).map((c) => <option key={c.slug} value={c.id}>{localName(c, locale as Locale)}</option>)}
          </select>
        </label>
        <label className={label}>{a.starts}<input className={inputClass} type="datetime-local" value={f.starts} onChange={(e) => set("starts", e.target.value)} /></label>
        <label className={label}>{a.ends}<input className={inputClass} type="datetime-local" value={f.ends} onChange={(e) => set("ends", e.target.value)} /></label>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" className="h-4 w-4" checked={f.homepage_alert} onChange={(e) => set("homepage_alert", e.target.checked)} />{a.homepageAlert}
        </label>
      </div>
      <button type="button" className={`${buttonPrimary} mt-3`} onClick={publish}>{a.publish}</button>
      {feedback.node}
    </section>
  );
}

interface LiveItem {
  id: string;
  kind: "announcement" | "news" | "alert";
  title_en: string | null;
  title_cy: string | null;
  source_name: string | null;
  link_url: string | null;
  published_at: string;
  status: string;
}

function LiveItems({ tick }: { tick: number }) {
  const { supabase, t, locale } = useAdmin();
  const a = t.admin.news;
  const [rows, setRows] = useState<LiveItem[]>([]);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    void supabase.from("community_updates").select("id, kind, title_en, title_cy, source_name, link_url, published_at, status")
      .eq("status", "published").order("published_at", { ascending: false }).limit(30)
      .then(({ data }) => setRows((data ?? []) as LiveItem[]));
  }, [supabase, tick, reload]);
  return (
    <section className={card} aria-labelledby="live-heading">
      <h2 id="live-heading" className="text-lg font-bold text-sea-900">{a.liveTitle}</h2>
      <ul className="mt-2 divide-y divide-slate-100">
        {rows.map((r) => (
          <HideRow key={r.id} id={r.id} rpc="moderation_hide_update" param="p_id" done={a.hidden} label={a.hide} onDone={() => setReload((n) => n + 1)}>
            <p className="font-medium">{pick(r, "title", locale as Locale)}</p>
            <p className="text-xs text-slate-500">
              {t.news.updates.kinds[r.kind]} · {sourceName(r.source_name, locale as Locale)} · {formatDate(r.published_at, locale)}
              {r.link_url && <> · <a className="underline" href={r.link_url} target="_blank" rel="noopener noreferrer">{t.admin.moderation.readItem}</a></>}
            </p>
          </HideRow>
        ))}
      </ul>
    </section>
  );
}

function HideRow({ id, rpc, param, label, done, onDone, children }: {
  id: string; rpc: string; param: string; label: string; done: string; onDone: () => void; children: React.ReactNode;
}) {
  const { supabase, t } = useAdmin();
  const feedback = useFeedback(t);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  return (
    <li className="py-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">{children}</div>
        {!open && <button type="button" className={buttonSecondary} onClick={() => setOpen(true)}>{label}</button>}
      </div>
      {open && (
        <div className="mt-2 space-y-2">
          <ReasonField t={t} id={`hide-${id}`} value={reason} onChange={setReason} />
          <button type="button" className={buttonPrimary} disabled={!isValidReason(reason)} onClick={async () => {
            const { error } = await supabase.rpc(rpc, { [param]: id, p_reason: reason });
            if (error) return feedback.fail(error);
            feedback.ok(done);
            onDone();
          }}>{label}</button>
        </div>
      )}
      {feedback.node}
    </li>
  );
}

function Events() {
  const { supabase, t, locale } = useAdmin();
  const a = t.admin.news;
  const feedback = useFeedback(t);
  const [rows, setRows] = useState<EventOccurrence[] | null>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const now = new Date();
    void supabase.rpc("events_list", { p_from: now.toISOString(), p_to: new Date(now.getTime() + 91 * 86400000).toISOString(), p_limit: 500 })
      .then(({ data }) => {
        const seen = new Set<string>();
        setRows(((data ?? []) as EventOccurrence[]).filter((e) => !seen.has(e.id) && seen.add(e.id)).slice(0, 50));
      });
  }, [supabase, reload]);

  async function feature(id: string, on: boolean) {
    const { error } = await supabase.rpc("admin_set_event_featured", { p_id: id, p_featured: on });
    if (error) return feedback.fail(error);
    setReload((n) => n + 1);
  }

  return (
    <section className={card} aria-labelledby="events-heading">
      <h2 id="events-heading" className="text-lg font-bold text-sea-900">{a.eventsTitle}</h2>
      {feedback.node}
      {rows && rows.length === 0 && <p className="mt-2 text-sm text-slate-600">{a.noEvents}</p>}
      <ul className="mt-2 divide-y divide-slate-100">
        {rows?.map((e) => (
          <HideRow key={e.id} id={e.id} rpc="moderation_remove_event" param="p_id" done={a.eventRemoved} label={a.removeEvent} onDone={() => setReload((n) => n + 1)}>
            <Link href={`${href(locale as Locale, "event")}?id=${e.id}`} className="font-medium text-teal-700 underline">{pick(e, "title", locale as Locale)}</Link>
            <p className="text-xs text-slate-500">
              {formatDate(e.occ_start, locale)} · {e.source_name ? format(a.fromFeed, { source: e.source_name }) : a.byMember}
            </p>
            <button type="button" className="mt-1 text-sm font-semibold text-teal-700 underline" onClick={() => feature(e.id, !e.featured)}>
              {e.featured ? a.unfeature : a.feature}
            </button>
          </HideRow>
        ))}
      </ul>
    </section>
  );
}
