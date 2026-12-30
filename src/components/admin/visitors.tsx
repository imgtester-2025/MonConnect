"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { AdminTools } from "@/components/admin/admin-tools";
import { Clicks } from "@/components/admin/link-clicks";
import { buttonSecondary, card, useFeedback } from "@/components/admin/ui";
import { format, type Dictionary } from "@/lib/i18n";
import { chartTop, countryName, visitPageLabel, type VisitorStatistics, type VisitRow } from "@/lib/visits";

const REFRESH_SECONDS = 10;
const ranges = ["1", "7", "30"] as const;
type Range = (typeof ranges)[number];

const heading = "text-lg text-sea-900";
const number = (n: number) => n.toLocaleString("en-GB");
const dateLocale = (locale: string) => (locale === "cy" ? ["cy-GB", "en-GB"] : "en-GB");
const visitsText = (t: Dictionary, n: number) => (n === 1 ? t.visitors.visitsOne : format(t.visitors.visits, { count: number(n) }));
const viewsText = (t: Dictionary, n: number) => (n === 1 ? t.visitors.viewsOne : format(t.visitors.views, { count: number(n) }));

/** Visitor statistics. The database gives them to the main administrator only. */
export function AdminVisitors() {
  return <AdminTools section="visitors" panels={{ visits: <Visits />, clicks: <Clicks /> }} />;
}

function Visits() {
  const { supabase, t, locale } = useAdmin();
  const v = t.visitors;
  const [range, setRange] = useState<Range>("1");
  const [loaded, setLoaded] = useState<{ range: Range; stats: VisitorStatistics } | null>(null);
  const [stale, setStale] = useState(false);
  const feedback = useFeedback(t);

  const load = useCallback(async (isCurrent: () => boolean) => {
    const { data, error } = await supabase.rpc("admin_visitor_statistics", { p_days: Number(range) });
    if (!isCurrent()) return;
    setStale(Boolean(error));
    if (error) return feedback.fail(error);
    feedback.clear();
    setLoaded({ range, stats: data as VisitorStatistics });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, range]);

  useEffect(() => {
    let current = true;
    const refresh = () => {
      if (document.visibilityState === "visible") void load(() => current);
    };
    refresh();
    const timer = window.setInterval(refresh, REFRESH_SECONDS * 1000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      current = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [load]);

  if (!loaded) return feedback.node ?? <p className="text-slate-600">{t.admin.common.loading}</p>;

  const { stats } = loaded;
  const time = new Intl.DateTimeFormat("en-GB", { timeStyle: "medium", timeZone: "Europe/London" }).format(new Date(stats.generated_at));
  const labels = {
    page: (value: string) => visitPageLabel(t, value),
    source: (value: string) => v.sources[value as keyof typeof v.sources] ?? value,
    country: (value: string) => countryName(value, locale, v.countryUnknown),
    device: (value: string) => v.devices[value as keyof typeof v.devices] ?? value,
    language: (value: string) => v.languages[value as keyof typeof v.languages] ?? value,
  };

  return (
    <div className="space-y-6">
      {feedback.node}
      {stale && <p className="text-sm text-slate-600">{format(v.stale, { time })}</p>}

      <section aria-labelledby="now-heading" className={`${card} grid gap-5 sm:grid-cols-[auto_1fr] sm:gap-10`}>
        <div>
          <h2 id="now-heading" className={`${heading} flex items-center gap-2`}>
            <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${stale ? "bg-slate-300" : "bg-teal-600 motion-safe:animate-pulse"}`} />
            {v.now}
          </h2>
          <p className="mt-1 text-6xl font-bold text-sea-900" data-visitors-now>{number(stats.now)}</p>
          <p className="mt-1 text-sm text-slate-500">{v.nowHint}</p>
        </div>
        <div>
          {stats.now === 0 ? <p className="text-slate-600">{v.nowNone}</p> : (
            <>
              <h3 className="text-sea-900">{v.nowPages}</h3>
              <Rows rows={stats.now_pages} label={labels.page} />
            </>
          )}
        </div>
      </section>

      <dl className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {(["today", "yesterday", "week", "month"] as const).map((key) => (
          <div key={key} className={card}>
            <dt className="text-sm font-semibold text-slate-600">{v.periods[key]}</dt>
            <dd>
              <span className="block text-2xl font-bold text-sea-900">{visitsText(t, stats.periods[key].visits)}</span>
              <span className="block text-sm text-slate-500">{viewsText(t, stats.periods[key].views)}</span>
            </dd>
          </div>
        ))}
      </dl>

      <div role="group" aria-label={v.range} className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-slate-600">{v.range}</span>
        {ranges.map((r) => (
          <button key={r} type="button" aria-pressed={range === r} onClick={() => setRange(r)}
            className={`${buttonSecondary} aria-pressed:border-sea-900 aria-pressed:bg-sea-900 aria-pressed:text-white`}>
            {v.ranges[r]}
          </button>
        ))}
      </div>

      <Chart key={loaded.range} stats={stats} byHour={loaded.range === "1"} t={t} locale={locale} />

      <div className="grid items-start gap-4 md:grid-cols-2">
        {(["page", "source", "country", "device", "language"] as const).map((kind) => (
          <section key={kind} aria-labelledby={`by-${kind}`} className={card}>
            <h2 id={`by-${kind}`} className={heading}>{v.breakdown[kind]}</h2>
            <p className="text-sm text-slate-500">{kind === "page" ? v.viewsHeading : v.visitsHeading}, {v.ranges[loaded.range].toLocaleLowerCase(locale)}</p>
            <Rows rows={stats.breakdown[kind] ?? []} label={labels[kind]} empty={v.nothing} />
            {kind === "country" && <p className="mt-3 text-sm text-slate-500">{v.countryNote}</p>}
          </section>
        ))}
      </div>

      <section aria-labelledby="about-heading" className={card}>
        <h2 id="about-heading" className={heading}>{v.about}</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-700">
          <li>{stats.since
            ? format(v.since, { date: new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: "long", timeZone: "Europe/London" }).format(new Date(stats.since)) })
            : v.notStarted}</li>
          {v.notes.map((n) => <li key={n}>{n}</li>)}
        </ul>
        <p className="mt-3 text-xs text-slate-500">{format(v.updated, { time, seconds: REFRESH_SECONDS })}</p>
      </section>
    </div>
  );
}

function Rows({ rows, label, empty }: { rows: VisitRow[]; label: (value: string) => string; empty?: string }) {
  if (rows.length === 0) return <p className="mt-3 text-slate-600">{empty}</p>;
  const most = Math.max(...rows.map((r) => r.total));
  return (
    <ul className="mt-3 space-y-2.5">
      {rows.map((r) => (
        <li key={r.value}>
          <span className="flex justify-between gap-4 text-sm">
            <span className="min-w-0 text-slate-700">{label(r.value)}</span>
            <span className="font-bold tabular-nums text-sea-900">{number(r.total)}</span>
          </span>
          <span aria-hidden="true" className="mt-1 block h-2 rounded-r bg-teal-600" style={{ width: `${Math.max((r.total / most) * 100, 1)}%` }} />
        </li>
      ))}
    </ul>
  );
}

function Chart({ stats, byHour, t, locale }: { stats: VisitorStatistics; byHour: boolean; t: Dictionary; locale: string }) {
  const v = t.visitors;
  const [picked, setPicked] = useState<number | null>(null);
  const bars = stats.chart;
  const top = chartTop(bars.map((b) => b.visits));
  const day = (at: string, long: boolean) =>
    new Intl.DateTimeFormat(dateLocale(locale), { weekday: long ? "long" : undefined, day: "numeric", month: long ? "long" : "short", timeZone: "UTC" }).format(new Date(`${at}T00:00:00Z`));
  const name = (at: string, long = true) => (byHour ? `${at}:00` : day(at, long));
  // About six labels, so they never run into each other on a phone.
  const every = Math.ceil(bars.length / (byHour ? 6 : 5));
  const shown = picked === null ? null : bars[picked];

  return (
    <section aria-labelledby="chart-heading" className={card}>
      <h2 id="chart-heading" className={heading}>{byHour ? v.chartToday : v.chartDays}</h2>
      <p className="min-h-6 text-sm text-slate-600">
        {shown ? <><strong className="text-sea-900">{name(shown.at)}</strong>: {visitsText(t, shown.visits)}, {viewsText(t, shown.views)}</> : v.chartHint}
      </p>
      <div aria-hidden="true" className="mt-4 flex gap-2" onPointerLeave={(e) => e.pointerType === "mouse" && setPicked(null)}>
        <div className="flex h-48 flex-col justify-between text-right text-xs tabular-nums text-slate-500">
          {[top, top / 2, 0].map((n) => <span key={n} className="-my-2 leading-4">{number(n)}</span>)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative h-48">
            {[0, 50, 100].map((y) => <span key={y} className="absolute inset-x-0 border-t border-slate-200" style={{ top: `${y}%` }} />)}
            <div className="absolute inset-0 flex">
              {bars.map((b, i) => (
                <span key={b.at} data-bar className="flex h-full flex-1 items-end justify-center px-px" onPointerEnter={() => setPicked(i)} onPointerDown={() => setPicked(i)}>
                  <span className={`w-full max-w-6 rounded-t ${picked === i ? "bg-sea-900" : "bg-teal-600"}`} style={{ height: `${(b.visits / top) * 100}%` }} />
                </span>
              ))}
            </div>
          </div>
          <div className="mt-1.5 flex text-xs text-slate-500">
            {bars.map((b, i) => (
              <span key={b.at} className="flex w-0 flex-1 justify-center whitespace-nowrap">{i % every === 0 ? name(b.at, false) : ""}</span>
            ))}
          </div>
        </div>
      </div>
      <details className="mt-4">
        <summary className="cursor-pointer text-sm font-semibold text-teal-700">{v.table}</summary>
        <table className="mt-2 w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-slate-600">
              <th scope="col" className="py-1.5 pr-3">{byHour ? v.time : v.day}</th>
              <th scope="col" className="py-1.5 pr-3 text-right">{v.visitsHeading}</th>
              <th scope="col" className="py-1.5 text-right">{v.viewsHeading}</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {bars.map((b) => (
              <tr key={b.at} className="border-b border-slate-100">
                <th scope="row" className="py-1 pr-3 font-normal">{name(b.at)}</th>
                <td className="py-1 pr-3 text-right">{number(b.visits)}</td>
                <td className="py-1 text-right">{number(b.views)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}
