"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useState } from "react";
import { Notice } from "@/components/auth/field";
import { AdSlot } from "@/components/business/ad-slot";
import { DemoBadge, formatDay, localName } from "@/components/marketplace/shared";
import { hostOf, pick, pickLang, sourceName, type UpdateItem, type UpdateKind } from "@/lib/events";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

const pageSize = 30;
type Tab = "all" | UpdateKind;
const tabs: Tab[] = ["all", "alert", "announcement", "news"];

export function kindTone(kind: UpdateKind, priority: number): string {
  if (kind === "alert" || priority >= 2) return "bg-alert-100 text-alert-700";
  if (priority === 1) return "bg-amber-100 text-amber-900";
  return kind === "announcement" ? "bg-teal-100 text-teal-800" : "bg-slate-100 text-slate-700";
}

export function UpdateCard({ item, t, locale, showCommunity = true }: { item: UpdateItem; t: Dictionary; locale: Locale; showCommunity?: boolean }) {
  const n = t.news.updates;
  const lang = pickLang(item, locale);
  const publisher = sourceName(item.source_name, locale);
  const source = publisher || hostOf(item.link_url);
  const body = locale === "cy" ? item.body_cy || item.body_en : item.body_en || item.body_cy;
  return (
    <li className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200" data-update={item.kind}>
      <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
        <span className={`rounded px-1.5 py-0.5 ${kindTone(item.kind, item.priority)}`}>{n.kinds[item.kind]}</span>
        {item.priority > 0 && <span className="rounded bg-amber-900 px-1.5 py-0.5 text-amber-50">{n.priority[String(item.priority) as "1" | "2"]}</span>}
        {item.origin === "demo" && <DemoBadge t={t} />}
        <span className="font-normal text-slate-600">{formatDay(item.published_at, locale)}</span>
        {showCommunity && item.community && (
          <Link href={`${href(locale, "community")}?slug=${item.community.slug}`} className="font-normal text-teal-700 underline">
            {localName(item.community, locale)}
          </Link>
        )}
      </div>
      <h3 className="mt-2 text-lg font-semibold text-sea-900" lang={lang !== locale ? lang : undefined}>{pick(item, "title", locale)}</h3>
      {pick(item, "summary", locale) && <p className="mt-1 text-slate-700" lang={lang !== locale ? lang : undefined}>{pick(item, "summary", locale)}</p>}
      {body && <p className="mt-2 whitespace-pre-line text-slate-700">{body}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        {item.link_url && source && (
          <a href={item.link_url} target="_blank" rel="noopener noreferrer nofollow" className="font-semibold text-teal-700 underline">
            {format(n.readOn, { source })}
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        )}
        {!item.link_url && publisher && <span className="text-slate-600">{format(n.source, { source: publisher })}</span>}
        {item.ends_at && item.kind !== "news" && <span className="text-slate-600">{format(n.until, { date: formatDay(item.ends_at, locale) })}</span>}
      </div>
    </li>
  );
}

/** The Island Updates page: notices, alerts and news headlines, newest first. */
export function UpdatesList({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const n = t.news.updates;
  const [tab, setTab] = useState<Tab>("all");
  const [items, setItems] = useState<UpdateItem[] | null>(null);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async (before: string | null) => {
    if (!supabase) return;
    const { data, error } = await supabase.rpc("updates_list", { p_kind: tab === "all" ? null : tab, p_before: before, p_limit: pageSize });
    if (error) return setFailed(true);
    const rows = (data ?? []) as UpdateItem[];
    setItems((prev) => (before ? [...(prev ?? []), ...rows] : rows));
    setMore(rows.length === pageSize);
  }, [supabase, tab]);

  useEffect(() => {
    setItems(null);
    void load(null);
  }, [load]);

  if (!supabase) return <Notice tone="info">{t.news.unavailable}</Notice>;
  return (
    <div className="space-y-4">
      <div role="tablist" aria-label={n.title} className="flex flex-wrap gap-2">
        {tabs.map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`rounded-full px-4 py-1.5 text-sm font-semibold ring-1 ${tab === k ? "bg-sea-900 text-white ring-sea-900" : "bg-white text-sea-900 ring-slate-300 hover:ring-teal-600"}`}>
            {n.tabs[k]}
          </button>
        ))}
      </div>
      {failed && <Notice tone="error">{t.auth.genericError}</Notice>}
      {items === null && !failed && <p className="text-slate-600">{t.news.loading}</p>}
      {items && items.length === 0 && <p className="rounded-xl bg-white p-4 text-slate-700 shadow-sm">{n.empty}</p>}
      <ul className="space-y-3">
        {items?.map((item, i) => (
          <Fragment key={item.id}>
            <UpdateCard item={item} t={t} locale={locale} />
            {i === Math.min(3, items.length - 1) && <li className="empty:hidden"><AdSlot placement="in_content" t={t} /></li>}
          </Fragment>
        ))}
      </ul>
      {more && items && (
        <button type="button" className="rounded-md border border-slate-300 bg-white px-4 py-2 font-semibold text-sea-900 hover:bg-slate-50"
          onClick={() => load(items[items.length - 1].published_at)}>
          {t.news.loadMore}
        </button>
      )}
    </div>
  );
}

/** Homepage alerts panel: live alerts when there are any, an honest empty state otherwise. */
export function HomeAlerts({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const [items, setItems] = useState<UpdateItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!supabase) return;
    // A failed load must never read as "no alerts" (for example when offline).
    void supabase.rpc("homepage_alerts").then(({ data, error }) => {
      setFailed(Boolean(error));
      setItems((data ?? []) as UpdateItem[]);
    });
  }, [supabase]);

  if (!supabase) {
    return (
      <>
        <p className="mt-1 text-sm font-semibold uppercase tracking-wide text-slate-500">{t.status.notConnected}</p>
        <p className="mt-2 text-slate-700">{t.home.alertsEmpty}</p>
      </>
    );
  }
  if (items === null) return <p className="mt-2 text-slate-600">{t.news.loading}</p>;
  if (failed) return <p className="mt-2 font-semibold text-alert-700">{t.travel.alertsFailed}</p>;
  return (
    <>
      {items.length === 0 ? (
        <p className="mt-2 text-slate-700">{t.news.home.alertsNone}</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {items.map((a) => (
            <li key={a.id} className={`rounded-lg p-3 ${kindTone(a.kind, a.priority)}`} data-alert>
              <p className="font-semibold">{pick(a, "title", locale)}</p>
              {pick(a, "summary", locale) && <p className="mt-1 text-sm">{pick(a, "summary", locale)}</p>}
              <p className="mt-1 text-xs">
                {a.source_name && format(t.news.home.alertsSource, { source: sourceName(a.source_name, locale) })}
                {a.link_url && (
                  <> · <a href={a.link_url} target="_blank" rel="noopener noreferrer" className="font-semibold underline">{format(t.news.updates.readOn, { source: sourceName(a.source_name, locale) || hostOf(a.link_url) })}</a></>
                )}
              </p>
            </li>
          ))}
        </ul>
      )}
      <Link href={href(locale, "updates")} className="mt-3 inline-block text-sm font-semibold text-teal-700 underline">{t.news.home.alertsMore}</Link>
    </>
  );
}
