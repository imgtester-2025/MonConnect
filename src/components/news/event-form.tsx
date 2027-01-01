"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import { clearPictures, EventPicture, noPicture, type PictureDraft } from "@/components/news/event-picture";
import { sendPicture } from "@/components/news/poster";
import { BlockedPost } from "@/components/marketplace/check-result";
import { fieldLabel, formatDay, localName, SignInPrompt, useMemberId } from "@/components/marketplace/shared";
import {
  draftProblems, eventCategories, eventHref, isoToUkLocal, pick, recurrences, ukLocalToIso,
  type CommunityBrief, type Draft, type EventCategory, type EventModeration, type EventStatus, type Recurrence,
} from "@/lib/events";
import type { Dictionary, Locale } from "@/lib/i18n";
import type { BotCategory } from "@/lib/moderation";
import { href } from "@/lib/routes";
import { byLabel, byName } from "@/lib/sort";
import { getSupabase } from "@/lib/supabase/client";


const empty: Draft = {
  title_en: "", title_cy: "", summary_en: "", summary_cy: "", description: "", category: "community", starts: "", ends: "", all_day: false,
  recurrence: "none", recurrence_until: "", venue_name: "", address: "", community: "", organiser_name: "", organiser_url: "", ticket_url: "",
  is_free: false, price_text: "", accessibility_notes: "", status: "scheduled", status_note: "",
};

interface MyEvent {
  id: string;
  title_en: string | null;
  title_cy: string | null;
  starts_at: string;
  moderation: EventModeration;
}

export function EventForm({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const f = t.news.form;
  const id = useSearchParams().get("id");
  const uid = useMemberId(supabase);
  const [d, setD] = useState<Draft>(empty);
  const [communities, setCommunities] = useState<CommunityBrief[]>([]);
  const [mine, setMine] = useState<MyEvent[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [message, setMessage] = useState<{ tone: "info" | "error"; text: React.ReactNode } | null>(null);
  const [busy, setBusy] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(id);
  const [confirming, setConfirming] = useState(false);
  const [picture, setPicture] = useState<PictureDraft>(noPicture);
  const [pictureTick, setPictureTick] = useState(0);

  const loadMine = useCallback(async () => {
    if (!supabase || !uid) return;
    const { data } = await supabase.from("events").select("id, title_en, title_cy, starts_at, moderation")
      .eq("submitted_by", uid).order("starts_at", { ascending: false }).limit(50);
    setMine((data ?? []) as MyEvent[]);
  }, [supabase, uid]);

  useEffect(() => {
    if (!supabase) return;
    void supabase.rpc("community_list").then(({ data }) => setCommunities((data ?? []) as CommunityBrief[]));
  }, [supabase]);
  useEffect(() => {
    void loadMine();
  }, [loadMine]);
  useEffect(() => {
    if (!supabase || !uid || !id) return;
    void supabase.from("events").select("*, community:communities(slug)").eq("id", id).maybeSingle().then(({ data }) => {
      if (!data) return;
      const e = data as Record<string, unknown> & { community: { slug: string } | null };
      const s = (k: string) => (e[k] as string | null) ?? "";
      setD({
        title_en: s("title_en"), title_cy: s("title_cy"), summary_en: s("summary_en"), summary_cy: s("summary_cy"), description: s("description"),
        category: e.category as EventCategory, starts: isoToUkLocal(s("starts_at")), ends: isoToUkLocal(e.ends_at as string | null),
        all_day: !!e.all_day, recurrence: e.recurrence as Recurrence, recurrence_until: s("recurrence_until"), venue_name: s("venue_name"),
        address: s("address"), community: e.community?.slug ?? "", organiser_name: s("organiser_name"), organiser_url: s("organiser_url"),
        ticket_url: s("ticket_url"), is_free: !!e.is_free, price_text: s("price_text"), accessibility_notes: s("accessibility_notes"),
        status: e.status as EventStatus, status_note: s("status_note"),
      });
    });
  }, [supabase, uid, id]);

  if (!supabase) return <Notice tone="info">{t.news.unavailable}</Notice>;
  if (uid === undefined) return <p className="text-slate-600">{t.news.loading}</p>;
  if (uid === null) return <SignInPrompt locale={locale} text={t.news.whatsOn.signInToSubmit} />;

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((prev) => ({ ...prev, [k]: v }));
  const text = (k: keyof Draft, label: string, opts: { max?: number; hint?: string; type?: string; area?: boolean } = {}) => (
    <label className="block" htmlFor={`ev-${k}`}>
      <span className={fieldLabel}>{label}</span>
      {opts.area ? (
        <textarea id={`ev-${k}`} className={inputClass} rows={5} maxLength={opts.max} value={d[k] as string} onChange={(e) => set(k, e.target.value as never)} />
      ) : (
        <input id={`ev-${k}`} type={opts.type ?? "text"} className={inputClass} maxLength={opts.max} value={d[k] as string}
          onChange={(e) => set(k, e.target.value as never)} aria-describedby={opts.hint ? `ev-${k}-hint` : undefined} />
      )}
      {opts.hint && <span id={`ev-${k}-hint`} className="mt-0.5 block text-xs text-slate-500">{opts.hint}</span>}
    </label>
  );

  async function save() {
    const p = draftProblems(d, f);
    if (picture.file && !picture.rights) p.push(f.picture.needRights);
    setProblems(p);
    setMessage(null);
    if (p.length) return;
    setBusy(true);
    const starts = ukLocalToIso(d.all_day ? d.starts.slice(0, 10) : d.starts)!;
    const ends = d.ends ? ukLocalToIso(d.all_day ? d.ends.slice(0, 10) : d.ends) : null;
    const { data, error } = await supabase!.rpc("event_save", {
      p_id: savedId,
      p: { ...d, starts_at: starts, ends_at: ends, starts: undefined, ends: undefined },
    });
    if (error) {
      setBusy(false);
      return setMessage({ tone: "error", text: error.message });
    }
    const r = data as { id: string; moderation: EventModeration } | { moderation: "blocked"; category: BotCategory; matched: string | null };
    if (r.moderation === "blocked") {
      setBusy(false);
      const { category, matched } = r as { category: BotCategory; matched: string | null };
      return setMessage({ tone: "error", text: <BlockedPost t={t} locale={locale} category={category} matched={matched} /> });
    }
    setSavedId(r.id);
    const saved = r.moderation === "published" ? f.savedPublished : f.savedPending;
    const problem = picture.file ? await sendPicture(supabase!, uid!, r.id, picture.file, picture.credit) : null;
    setBusy(false);
    if (problem) setMessage({ tone: "error", text: `${saved} ${f.picture.notSent} ${f.picture[problem]}` });
    else setMessage({ tone: "info", text: picture.file ? `${saved} ${f.picture.sent}` : saved });
    if (!problem) setPicture(noPicture);
    setPictureTick((n) => n + 1);
    void loadMine();
  }

  async function withdraw() {
    if (!savedId) return;
    setBusy(true);
    // Files go first: once the event has gone, nothing would say whose they were.
    if (!await clearPictures(supabase!, savedId)) {
      setBusy(false);
      setConfirming(false);
      return setMessage({ tone: "error", text: f.picture.removeFailed });
    }
    const { error } = await supabase!.rpc("event_withdraw", { p_id: savedId });
    setBusy(false);
    setConfirming(false);
    if (error) return setMessage({ tone: "error", text: error.message });
    setSavedId(null);
    setD(empty);
    setPicture(noPicture);
    setMessage({ tone: "info", text: f.withdrawn });
    void loadMine();
  }

  const sorted = byName(communities, locale);
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
      <form className="space-y-4 rounded-xl bg-white p-6 shadow-sm" onSubmit={(e) => { e.preventDefault(); void save(); }} noValidate>
        <h1 className="text-2xl font-bold text-sea-900">{savedId ? f.editTitle : f.newTitle}</h1>
        <p className="text-sm text-slate-700">{f.intro}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {text("title_en", f.titleEn, { max: 160, hint: f.titleHint })}
          {text("title_cy", f.titleCy, { max: 160 })}
          {text("summary_en", f.summaryEn, { max: 300 })}
          {text("summary_cy", f.summaryCy, { max: 300 })}
        </div>
        {text("description", f.description, { max: 4000, area: true })}
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block" htmlFor="ev-category">
            <span className={fieldLabel}>{f.category}</span>
            <select id="ev-category" className={inputClass} value={d.category} onChange={(e) => set("category", e.target.value as EventCategory)}>
              {byLabel(eventCategories, (c) => t.news.categories[c], locale).map((c) => <option key={c} value={c}>{t.news.categories[c]}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2 self-end pb-2 text-sm font-medium">
            <input type="checkbox" className="h-4 w-4" checked={d.all_day} onChange={(e) => set("all_day", e.target.checked)} />
            {f.allDay}
          </label>
          {text("starts", f.starts, { type: d.all_day ? "date" : "datetime-local" })}
          {text("ends", f.ends, { type: d.all_day ? "date" : "datetime-local" })}
          <label className="block" htmlFor="ev-recurrence">
            <span className={fieldLabel}>{f.recurrence}</span>
            <select id="ev-recurrence" className={inputClass} value={d.recurrence} onChange={(e) => set("recurrence", e.target.value as Recurrence)}>
              {recurrences.map((r) => <option key={r} value={r}>{t.news.recurrence[r]}</option>)}
            </select>
          </label>
          {d.recurrence !== "none" && text("recurrence_until", f.until, { type: "date" })}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {text("venue_name", f.venue, { max: 160 })}
          <label className="block" htmlFor="ev-community">
            <span className={fieldLabel}>{f.community}</span>
            <select id="ev-community" className={inputClass} value={d.community} onChange={(e) => set("community", e.target.value)}>
              <option value="">{f.chooseCommunity}</option>
              {sorted.map((c) => <option key={c.slug} value={c.slug}>{localName(c, locale)}</option>)}
            </select>
          </label>
        </div>
        {text("address", f.address, { max: 300 })}
        <div className="grid gap-4 sm:grid-cols-2">
          {text("organiser_name", f.organiser, { max: 160 })}
          {text("organiser_url", f.organiserUrl, { max: 500, type: "url" })}
          {text("ticket_url", f.ticketUrl, { max: 500, type: "url" })}
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" className="h-4 w-4" checked={d.is_free} onChange={(e) => set("is_free", e.target.checked)} />
              {f.free}
            </label>
            {!d.is_free && text("price_text", f.price, { max: 80 })}
          </div>
        </div>
        {text("accessibility_notes", f.accessibility, { max: 500, hint: f.accessibilityHint })}
        <EventPicture supabase={supabase} uid={uid} eventId={savedId} t={t} value={picture} onChange={setPicture} tick={pictureTick} />
        {savedId && (
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block" htmlFor="ev-status">
              <span className={fieldLabel}>{f.status}</span>
              <select id="ev-status" className={inputClass} value={d.status} onChange={(e) => set("status", e.target.value as EventStatus)}>
                {(["scheduled", "postponed", "cancelled"] as EventStatus[]).map((s) => <option key={s} value={s}>{t.news.statuses[s]}</option>)}
              </select>
            </label>
            {d.status !== "scheduled" && text("status_note", f.statusNote, { max: 300 })}
          </div>
        )}
        {problems.length > 0 && (
          <ul role="alert" className="list-disc rounded-md bg-alert-100 p-3 pl-8 text-sm text-alert-700">
            {problems.map((p) => <li key={p}>{p}</li>)}
          </ul>
        )}
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={busy} className="rounded-md bg-teal-600 px-4 py-2 font-semibold text-white hover:bg-teal-700 disabled:opacity-50">
            {busy ? f.saving : f.save}
          </button>
          {savedId && <Link href={eventHref(href(locale, "event"), savedId)} className="text-sm font-semibold text-teal-700 underline">{f.view}</Link>}
          {savedId && !confirming && (
            <button type="button" className="text-sm font-semibold text-alert-700 underline" onClick={() => setConfirming(true)}>{f.withdraw}</button>
          )}
          {confirming && (
            <span className="flex items-center gap-2 text-sm">
              {f.confirmWithdraw}
              <button type="button" disabled={busy} className="rounded-md bg-alert-700 px-3 py-1 font-semibold text-white" onClick={withdraw}>{f.confirmYes}</button>
            </span>
          )}
        </div>
      </form>
      <aside className="space-y-2 rounded-xl bg-white p-4 shadow-sm" aria-labelledby="my-events">
        <h2 id="my-events" className="text-lg font-bold text-sea-900">{f.yourEvents}</h2>
        {mine.length === 0 ? <p className="text-sm text-slate-600">{f.noEvents}</p> : (
          <ul className="space-y-2 text-sm">
            {mine.map((m) => (
              <li key={m.id}>
                <Link href={eventHref(href(locale, "event"), m.id)} className="font-semibold text-teal-700 underline">{pick(m, "title", locale)}</Link>
                <span className="block text-slate-600">{formatDay(m.starts_at, locale)} · {t.news.moderation[m.moderation]}</span>
              </li>
            ))}
          </ul>
        )}
      </aside>
    </div>
  );
}
