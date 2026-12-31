"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Notice } from "@/components/auth/field";
import { posterUrl } from "@/components/news/poster";
import { DemoBadge, localName } from "@/components/marketplace/shared";
import {
  buildIcs, formatEventWhen, osmSearchLink, pick, pickLang, type CommunityBrief, type EventCategory, type EventModeration, type EventPoster, type EventStatus, type Recurrence,
} from "@/lib/events";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { usePageMeta } from "@/components/use-page-meta";
import { getSupabase } from "@/lib/supabase/client";

interface EventDetail {
  id: string;
  title_en: string | null;
  title_cy: string | null;
  summary_en: string | null;
  summary_cy: string | null;
  description: string | null;
  category: EventCategory;
  starts_at: string;
  ends_at: string | null;
  all_day: boolean;
  recurrence: Recurrence;
  venue_name: string | null;
  address: string | null;
  community: CommunityBrief | null;
  organiser_name: string | null;
  organiser_url: string | null;
  ticket_url: string | null;
  price_text: string | null;
  is_free: boolean;
  accessibility_notes: string | null;
  status: EventStatus;
  status_note: string | null;
  moderation: EventModeration;
  moderation_note: string | null;
  source_name: string | null;
  source_url: string | null;
  origin: "genuine" | "demo";
  poster?: EventPoster | null;
  mine: boolean;
  next: { start: string; end: string | null }[];
}

const row = "grid gap-1 border-t border-slate-100 py-3 sm:grid-cols-[10rem_1fr]";

export function EventPage({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const id = useSearchParams().get("id");
  const ev = t.news.event;
  const [e, setE] = useState<EventDetail | null | undefined>(undefined);

  useEffect(() => {
    if (!supabase || !id) return setE(null);
    void supabase.rpc("event_page", { p_id: id }).then(({ data }) => setE((data as EventDetail | null) ?? null));
  }, [supabase, id]);

  usePageMeta({ locale, path: "event", param: "id", value: id, title: e && (e.moderation === "published" ? pick(e, "title", locale) : null), description: e && pick(e, "summary", locale) });

  if (!supabase) return <Notice tone="info">{t.news.unavailable}</Notice>;
  if (e === undefined) return <p className="text-slate-600">{t.news.loading}</p>;
  const back = <Link href={href(locale, "whats-on")} className="text-sm font-semibold text-teal-700 underline">← {ev.back}</Link>;
  if (e === null) return <div className="space-y-4">{back}<Notice tone="info">{ev.notFound}</Notice></div>;

  const title = pick(e, "title", locale);
  const lang = pickLang(e, locale);
  const dates = e.next.length ? e.next : [{ start: e.starts_at, end: e.ends_at }];
  const poster = e.poster ? posterUrl(supabase, e.poster.path) : null;
  const where = [e.venue_name, e.address, e.community && localName(e.community, locale)].filter(Boolean).join(", ");

  function download() {
    const first = dates[0];
    const ics = buildIcs({ id: e!.id, title, start: first.start, end: first.end, allDay: e!.all_day, location: where, url: window.location.href, description: pick(e!, "summary", locale) });
    const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "event.ics";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <article className="space-y-4">
      {back}
      {e.mine && (
        <div className="rounded-xl bg-sand-100 p-4 text-sm">
          <p>{ev.yours} <strong>{t.news.moderation[e.moderation]}</strong></p>
          {e.moderation !== "published" && <p className="mt-1">{ev.pending}</p>}
          {e.moderation_note && <p className="mt-1">{format(ev.moderatorNote, { note: e.moderation_note })}</p>}
          <Link href={`${href(locale, "whats-on/submit")}?id=${e.id}`} className="mt-2 inline-block font-semibold text-teal-700 underline">{ev.edit}</Link>
        </div>
      )}
      <div className="rounded-xl bg-white p-6 shadow-sm">
        <div className="flex flex-wrap gap-2 text-xs font-semibold">
          <span className="rounded bg-sea-100 px-1.5 py-0.5 text-sea-900">{t.news.categories[e.category]}</span>
          {e.status !== "scheduled" && <span className="rounded bg-alert-100 px-1.5 py-0.5 text-alert-700">{t.news.statuses[e.status]}</span>}
          {e.origin === "demo" && <DemoBadge t={t} />}
        </div>
        <h1 className="mt-2 text-3xl font-bold text-sea-900" lang={lang !== locale ? lang : undefined}>{title}</h1>
        {pick(e, "summary", locale) && <p className="mt-2 text-lg text-slate-700">{pick(e, "summary", locale)}</p>}
        {e.status_note && <p className="mt-2 rounded bg-alert-100 p-2 text-sm text-alert-700">{e.status_note}</p>}

        {poster && (
          <figure className="mt-4">
            <a href={poster} target="_blank" rel="noopener noreferrer" className="inline-block max-w-full">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={poster} alt={format(ev.posterAlt, { title })} className="max-h-[36rem] max-w-full rounded-lg ring-1 ring-slate-200" />
              <span className="mt-1 block text-sm font-semibold text-teal-700 underline">{ev.posterFull}</span>
            </a>
            {e.poster?.credit && <figcaption className="text-xs text-slate-500">{format(ev.posterCredit, { name: e.poster.credit })}</figcaption>}
          </figure>
        )}

        <dl className="mt-4">
          <div className={row}>
            <dt className="font-semibold">{e.recurrence !== "none" ? ev.nextDates : ev.when}</dt>
            <dd>
              <ul>{dates.map((d) => <li key={d.start}>{formatEventWhen(d.start, d.end, e.all_day, locale)}</li>)}</ul>
              {e.recurrence !== "none" && <p className="text-sm text-slate-600">{t.news.recurrence[e.recurrence]}</p>}
              <button type="button" onClick={download} className="mt-2 text-sm font-semibold text-teal-700 underline">{ev.addToCalendar}</button>
            </dd>
          </div>
          {where && (
            <div className={row}>
              <dt className="font-semibold">{ev.where}</dt>
              <dd>
                {where}
                {e.venue_name && (
                  <> · <a href={osmSearchLink(where)} target="_blank" rel="noopener noreferrer" className="text-teal-700 underline">{ev.map}</a></>
                )}
              </dd>
            </div>
          )}
          <div className={row}>
            <dt className="font-semibold">{ev.price}</dt>
            <dd>{e.is_free ? t.news.whatsOn.free : e.price_text || "—"}</dd>
          </div>
          {(e.organiser_name || e.organiser_url) && (
            <div className={row}>
              <dt className="font-semibold">{ev.organiser}</dt>
              <dd>
                {e.organiser_url ? <a href={e.organiser_url} target="_blank" rel="noopener noreferrer nofollow" className="text-teal-700 underline">{e.organiser_name || e.organiser_url}</a> : e.organiser_name}
              </dd>
            </div>
          )}
          {e.ticket_url && (
            <div className={row}>
              <dt className="font-semibold">{ev.tickets}</dt>
              <dd><a href={e.ticket_url} target="_blank" rel="noopener noreferrer nofollow" className="text-teal-700 underline">{new URL(e.ticket_url).hostname}</a></dd>
            </div>
          )}
          {e.accessibility_notes && (
            <div className={row}>
              <dt className="font-semibold">{ev.accessibility}</dt>
              <dd>{e.accessibility_notes}</dd>
            </div>
          )}
        </dl>
        {e.description && <p className="mt-4 whitespace-pre-line text-slate-800">{e.description}</p>}
        {e.source_name && (
          <p className="mt-4 text-sm text-slate-600">
            {format(ev.source, { source: e.source_name })}
            {e.source_url && <> · <a href={e.source_url} target="_blank" rel="noopener noreferrer nofollow" className="text-teal-700 underline">{ev.sourceLink}</a></>}
          </p>
        )}
        <p className="mt-2 text-xs text-slate-500">{ev.checkNote}</p>
      </div>
    </article>
  );
}
