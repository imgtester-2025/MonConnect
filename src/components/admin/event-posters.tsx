"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { buttonPrimary, buttonSecondary, card, formatDate, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { EVENT_POSTERS_BUCKET, posterUrl } from "@/components/news/poster";
import { eventHref, pick, smallPoster, type Bilingual } from "@/lib/events";
import { format, type Locale } from "@/lib/i18n";
import { cleanImage } from "@/lib/images";
import { imageProblem } from "@/lib/marketplace/model";
import { href } from "@/lib/routes";

interface UpcomingEvent extends Bilingual {
  id: string;
  starts_at: string;
}
interface Poster {
  id: string;
  event_id: string | null;
  storage_path: string;
  permission_note: string;
  credit: string | null;
  event: (Bilingual & { moderation: string }) | null;
}

const smallSide = 480;

/** Posters for What's On, each added only once its organiser has agreed. */
export function EventPosters({ tick }: { tick: number }) {
  const { supabase, t, locale } = useAdmin();
  const p = t.admin.news.posters;
  const feedback = useFeedback(t);
  const [events, setEvents] = useState<UpcomingEvent[]>([]);
  const [posters, setPosters] = useState<Poster[] | null>(null);
  const [eventId, setEventId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [permission, setPermission] = useState("");
  const [credit, setCredit] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const yesterday = new Date(Date.now() - 86400000).toISOString();
    const [upcoming, current] = await Promise.all([
      supabase.from("events").select("id, title_en, title_cy, starts_at").eq("moderation", "published")
        .or(`starts_at.gte.${yesterday},ends_at.gte.${yesterday},recurrence.neq.none`).order("starts_at").order("id").limit(1000),
      supabase.from("event_posters").select("id, event_id, storage_path, permission_note, credit, event:events(title_en, title_cy, moderation)").order("created_at", { ascending: false }).limit(1000),
    ]);
    const error = upcoming.error ?? current.error;
    if (error) return feedback.fail(error);
    setEvents((upcoming.data ?? []) as UpcomingEvent[]);
    setPosters((current.data ?? []) as unknown as Poster[]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => {
    void load();
  }, [load, tick]);

  const files = (path: string) => [path, smallPoster(path)];
  const bucket = () => supabase.storage.from(EVENT_POSTERS_BUCKET);
  const has = new Set(posters?.map((x) => x.event_id));

  async function add() {
    if (!file) return;
    feedback.clear();
    setBusy(true);
    try {
      const full = await cleanImage(file, { jpeg: true });
      const small = await cleanImage(file, { jpeg: true, max: smallSide });
      if (!full || !small) return feedback.fail(new Error(p.badFile));
      if (imageProblem(full)) return feedback.fail(new Error(p.tooBig));
      const path = `${eventId}/${crypto.randomUUID()}.jpg`;
      const [name, smallName] = files(path);
      for (const [to, body] of [[name, full], [smallName, small]] as const) {
        const stored = await bucket().upload(to, body, { contentType: body.type, upsert: false });
        if (stored.error) {
          await bucket().remove(files(path));
          return feedback.fail(stored.error);
        }
      }
      const { data: old, error } = await supabase.rpc("admin_event_poster_set", { p_event: eventId, p_path: path, p_permission: permission, p_credit: credit });
      if (error) {
        await bucket().remove(files(path));
        return feedback.fail(error);
      }
      const leftover = old ? (await bucket().remove(files(old as string))).error : null;
      if (leftover) feedback.fail(new Error(p.oldLeft));
      else feedback.ok(p.added);
      setEventId("");
      setFile(null);
      setPermission("");
      setCredit("");
      if (input.current) input.current.value = "";
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function remove(poster: Poster) {
    feedback.clear();
    setBusy(true);
    // The files go first: the record is only cleared once the picture itself is gone.
    const gone = await bucket().remove(files(poster.storage_path));
    const error = gone.error ?? (await supabase.rpc("admin_event_poster_remove", { p_id: poster.id })).error;
    setBusy(false);
    setConfirming(null);
    if (error) return feedback.fail(error);
    feedback.ok(p.removed);
    await load();
  }

  const label = "block text-sm font-medium";
  return (
    <section className={card} aria-labelledby="posters-heading">
      <h2 id="posters-heading" className="text-lg font-bold text-sea-900">{p.title}</h2>
      <p className="mt-1 max-w-prose text-sm text-slate-700">{p.intro}</p>
      <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <label className={label}>{p.event}
          <select className={inputClass} value={eventId} onChange={(e) => setEventId(e.target.value)}>
            <option value="">{p.chooseEvent}</option>
            {events.map((e) => (
              <option key={e.id} value={e.id}>{formatDate(e.starts_at, locale)}: {pick(e, "title", locale as Locale)}{has.has(e.id) ? ` (${p.hasOne})` : ""}</option>
            ))}
          </select>
        </label>
        <label className={label}>{p.file}
          <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="mt-1 block w-full text-sm file:mr-3 file:rounded-md file:border file:border-solid file:border-slate-300 file:bg-white file:px-3 file:py-1.5 file:font-semibold file:text-sea-900" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <span className="mt-0.5 block text-xs font-normal text-slate-500">{p.fileHint}</span>
        </label>
        <label className={label}>{p.permission}
          <input className={inputClass} maxLength={500} value={permission} onChange={(e) => setPermission(e.target.value)} />
          <span className="mt-0.5 block text-xs font-normal text-slate-500">{p.permissionHint}</span>
        </label>
        <label className={label}>{p.credit}
          <input className={inputClass} maxLength={120} value={credit} onChange={(e) => setCredit(e.target.value)} />
          <span className="mt-0.5 block text-xs font-normal text-slate-500">{p.creditHint}</span>
        </label>
        <div className="sm:col-span-2">
          <button type="submit" className={buttonPrimary} disabled={busy || !eventId || !file || permission.trim().length < 5}>{busy ? p.saving : has.has(eventId) ? p.replace : p.add}</button>
        </div>
      </form>
      {feedback.node}
      {posters && posters.length === 0 && <p className="mt-4 text-sm text-slate-600">{p.none}</p>}
      <ul className="mt-4 divide-y divide-slate-100" data-event-posters>
        {posters?.map((x) => (
          <li key={x.id} className="flex items-start gap-3 py-3 text-sm">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={posterUrl(supabase, smallPoster(x.storage_path))} alt="" className="h-20 w-16 shrink-0 rounded bg-slate-100 object-contain" loading="lazy" />
            <div className="min-w-0 flex-1">
              {x.event_id && x.event?.moderation === "published"
                ? <Link href={eventHref(href(locale as Locale, "event"), x.event_id)} className="font-medium text-teal-700 underline">{pick(x.event, "title", locale as Locale)}</Link>
                : <p className="font-medium">{x.event ? pick(x.event, "title", locale as Locale) : p.eventGone} {x.event && <span className="font-normal text-slate-600">({p.notShown})</span>}</p>}
              <p className="break-words text-slate-600">{format(p.permissionBy, { note: x.permission_note })}</p>
              {x.credit && <p className="break-words text-slate-600">{format(t.news.event.posterCredit, { name: x.credit })}</p>}
              {confirming === x.id ? (
                <span className="mt-2 flex flex-wrap items-center gap-2">
                  {p.confirm}
                  <button type="button" className={buttonPrimary} disabled={busy} onClick={() => remove(x)}>{p.remove}</button>
                  <button type="button" className={buttonSecondary} disabled={busy} onClick={() => setConfirming(null)}>{p.keep}</button>
                </span>
              ) : <button type="button" className="mt-1 font-semibold text-alert-700 underline" onClick={() => setConfirming(x.id)}>{p.remove}</button>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
