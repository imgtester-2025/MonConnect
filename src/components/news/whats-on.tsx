"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Fragment, useEffect, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import { AdSlot } from "@/components/business/ad-slot";
import { DemoBadge, localName, useMemberId } from "@/components/marketplace/shared";
import {
  eventCategories, eventHref, formatDayHeading, formatEventWhen, groupByDay, localDay, pick, pickLang, rangeFor, runningLast, smallPoster,
  type CommunityBrief, type EventCategory, type EventOccurrence, type RangeKey,
} from "@/lib/events";
import { posterUrl } from "@/components/news/poster";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { byLabel, byName } from "@/lib/sort";
import { getSupabase } from "@/lib/supabase/client";

export function EventRow({ e, t, locale }: { e: EventOccurrence; t: Dictionary; locale: Locale }) {
  const w = t.news.whatsOn;
  const lang = pickLang(e, locale);
  const supabase = getSupabase();
  return (
    <li>
      <Link href={eventHref(href(locale, "event"), e.id)} data-event={e.id}
        className="flex items-start gap-4 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 hover:ring-teal-600 focus-visible:ring-2 focus-visible:ring-teal-600">
        <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
          <span className="rounded bg-sea-100 px-1.5 py-0.5 text-sea-900">{t.news.categories[e.category]}</span>
          {e.featured && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900">{w.featured}</span>}
          {e.status !== "scheduled" && <span className="rounded bg-alert-100 px-1.5 py-0.5 text-alert-700">{t.news.statuses[e.status]}</span>}
          {e.is_free && <span className="rounded bg-teal-100 px-1.5 py-0.5 text-teal-800">{w.free}</span>}
          {e.recurrence !== "none" && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">{w.repeats}</span>}
          {e.origin === "demo" && <DemoBadge t={t} />}
        </div>
        <span className={`mt-1 block text-lg font-semibold text-sea-900 ${e.status === "cancelled" ? "line-through" : ""}`} lang={lang !== locale ? lang : undefined}>
          {pick(e, "title", locale)}
        </span>
        <span className="block text-sm text-slate-700">
          {formatEventWhen(e.occ_start, e.occ_end, e.all_day, locale)}
          {(e.venue_name || e.community) && <> · {[e.venue_name, e.community && localName(e.community, locale)].filter(Boolean).join(", ")}</>}
        </span>
        {pick(e, "summary", locale) && <span className="mt-1 block line-clamp-2 text-sm text-slate-600">{pick(e, "summary", locale)}</span>}
        {e.source_name && <span className="mt-1 block text-xs text-slate-500">{format(w.from, { source: e.source_name })}</span>}
        </div>
        {e.poster && supabase && (
          // The event's details are all in the text beside it, so the picture is decorative here.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={posterUrl(supabase, smallPoster(e.poster.path))} alt="" loading="lazy" className="h-28 w-20 shrink-0 rounded bg-slate-100 object-contain sm:h-32 sm:w-24" />
        )}
      </Link>
    </li>
  );
}

/** What's On: upcoming dates, grouped by day, with type, community and price filters. */
export function WhatsOn({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const w = t.news.whatsOn;
  const uid = useMemberId(supabase);
  // A link can open the page already filtered: ?range=week, ?category=music, ?community=amlwch, ?free=1.
  const params = useSearchParams();
  const [range, setRange] = useState<RangeKey>((["week", "month", "quarter"] as RangeKey[]).find((k) => k === params.get("range")) ?? "month");
  const [category, setCategory] = useState<EventCategory | "">(eventCategories.find((k) => k === params.get("category")) ?? "");
  const [community, setCommunity] = useState(() => (params.get("community") ?? "").replace(/[^a-z0-9-]/g, "").slice(0, 60));
  const [free, setFree] = useState(params.get("free") === "1");
  const [communities, setCommunities] = useState<CommunityBrief[]>([]);
  const [rows, setRows] = useState<EventOccurrence[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    void supabase.rpc("community_list").then(({ data }) => setCommunities((data ?? []) as CommunityBrief[]));
  }, [supabase]);

  useEffect(() => {
    if (!supabase) return;
    setRows(null);
    const { from, to } = rangeFor(range);
    void supabase.rpc("events_list", {
      p_from: from, p_to: to, p_category: category || null, p_community: community || null, p_free: free ? true : null,
    }).then(({ data, error }) => {
      setFailed(!!error);
      setRows((data ?? []) as EventOccurrence[]);
    });
  }, [supabase, range, category, community, free]);

  if (!supabase) return <Notice tone="info">{t.news.unavailable}</Notice>;
  const sorted = byName(communities, locale);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label={w.title} className="flex flex-wrap gap-2">
          {(["week", "month", "quarter"] as RangeKey[]).map((k) => (
            <button key={k} type="button" aria-pressed={range === k} onClick={() => setRange(k)}
              className={`rounded-full px-4 py-1.5 text-sm font-semibold ring-1 ${range === k ? "bg-sea-900 text-white ring-sea-900" : "bg-white text-sea-900 ring-slate-300 hover:ring-teal-600"}`}>
              {w.ranges[k]}
            </button>
          ))}
        </div>
        {uid ? (
          <Link href={href(locale, "whats-on/submit")} className="rounded-md bg-teal-600 px-4 py-2 font-semibold text-white hover:bg-teal-700">{w.submit}</Link>
        ) : uid === null ? (
          <Link href={href(locale, "account/sign-in")} className="text-sm font-semibold text-teal-700 underline">{w.signInToSubmit}</Link>
        ) : null}
      </div>
      <div className="grid gap-3 rounded-xl bg-white p-4 shadow-sm sm:grid-cols-3">
        <label className="block text-sm font-medium" htmlFor="ev-category">
          {w.category}
          <select id="ev-category" className={inputClass} value={category} onChange={(e) => setCategory(e.target.value as EventCategory | "")}>
            <option value="">{w.allCategories}</option>
            {byLabel(eventCategories, (c) => t.news.categories[c], locale).map((c) => <option key={c} value={c}>{t.news.categories[c]}</option>)}
          </select>
        </label>
        <label className="block text-sm font-medium" htmlFor="ev-community">
          {w.community}
          <select id="ev-community" className={inputClass} value={community} onChange={(e) => setCommunity(e.target.value)}>
            <option value="">{w.allCommunities}</option>
            {sorted.map((c) => <option key={c.slug} value={c.slug}>{localName(c, locale)}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 self-end pb-2 text-sm font-medium">
          <input type="checkbox" checked={free} onChange={(e) => setFree(e.target.checked)} className="h-4 w-4" />
          {w.freeOnly}
        </label>
      </div>
      {failed && <Notice tone="error">{t.auth.genericError}</Notice>}
      {rows === null ? (
        <p className="text-slate-600">{t.news.loading}</p>
      ) : rows.length === 0 ? (
        <p className="rounded-xl bg-white p-4 text-slate-700 shadow-sm">{w.empty}</p>
      ) : (
        <>
          <p className="text-sm text-slate-600" aria-live="polite">{rows.length === 1 ? w.countOne : format(w.count, { count: rows.length })}</p>
          {groupByDay(rows, localDay(new Date().toISOString())).map(([day, list], i) => (
            <Fragment key={day}>
            <section aria-labelledby={`day-${day}`}>
              <h2 id={`day-${day}`} className="mb-2 text-lg font-bold text-sea-900">{formatDayHeading(day, locale)}</h2>
              <ul className="space-y-2">
                {list.map((e) => <EventRow key={`${e.id}-${e.occ_start}`} e={e} t={t} locale={locale} />)}
              </ul>
            </section>
            {i === 0 && <AdSlot placement="in_content" t={t} />}
            </Fragment>
          ))}
        </>
      )}
      <p className="text-sm text-slate-600">{w.feedNote}</p>
    </div>
  );
}

/** Homepage: the next few dates, featured events first. */
export function HomeEvents({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const [rows, setRows] = useState<EventOccurrence[] | null>(null);
  useEffect(() => {
    if (!supabase) return;
    const { from, to } = rangeFor("month");
    void supabase.rpc("events_list", { p_from: from, p_to: to, p_limit: 40 }).then(({ data }) => {
      const list = runningLast((data ?? []) as EventOccurrence[], localDay(new Date().toISOString()));
      const seen = new Set<string>();
      const firsts = list.filter((e) => e.status !== "cancelled" && !seen.has(e.id) && seen.add(e.id));
      setRows([...firsts.filter((e) => e.featured), ...firsts.filter((e) => !e.featured)].slice(0, 4));
    });
  }, [supabase]);
  const links = (
    <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm font-semibold text-teal-700">
      <Link href={href(locale, "whats-on")} className="underline">{t.news.home.eventsMore}</Link>
      <Link href={href(locale, "whats-on/submit")} className="underline">{t.explore.listEvent}</Link>
    </p>
  );
  if (!supabase || (rows && rows.length === 0)) return <><p className="mt-2 text-slate-700">{t.home.featuredEventsEmpty}</p>{links}</>;
  if (!rows) return <p className="mt-2 text-slate-600">{t.news.loading}</p>;
  return (
    <>
      <ul className="mt-3 space-y-2">
        {rows.map((e) => <EventRow key={e.id} e={e} t={t} locale={locale} />)}
      </ul>
      {links}
    </>
  );
}
