"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import { formatDay, localName } from "@/components/marketplace/shared";
import { UpdateCard } from "@/components/news/updates";
import { OperatorList } from "@/components/reviews/pages";
import { BridgeAlerts } from "@/components/travel/bridge-status";
import { LiveBusMap } from "@/components/travel/bus-map";
import { BusRouteList, StopRoutes } from "@/components/travel/bus-routes";
import { TrafficCameraLink } from "@/components/travel/cameras";
import { FerryTimes } from "@/components/travel/ferries";
import { StopMap } from "@/components/travel/stop-map";
import { ViewToggle, type ListOrMap } from "@/components/live-map/view-toggle";
import type { UpdateItem } from "@/lib/events";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { directionsLink, distanceLabel } from "@/lib/places";
import { href } from "@/lib/routes";
import { usePageMeta } from "@/components/use-page-meta";
import { byLabel } from "@/lib/sort";
import { getSupabase } from "@/lib/supabase/client";
import {
  boardState, clockTime, stationFor, stopLabel, stopModes, trainBookingUrl, type Board, type RailStation, type StopCard, type StopDetail, type StopMode, type TravelLink,
} from "@/lib/travel";

const sectionCard = "rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:p-6";

/** The travel centre: alerts, train departure boards, stops and official links. */
export function TravelHub({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  if (!supabase) return <Notice tone="info">{t.travel.unavailable}</Notice>;
  return (
    <div className="space-y-6">
      <nav aria-label={t.travel.title} className="flex flex-wrap gap-2 text-sm font-semibold">
        {(["alerts", "trains", "ferries", "cameras", "live", "routes", "buses", "links"] as const).map((s) => (
          <a key={s} href={`#${s}`} className="rounded-full bg-white px-3 py-1.5 text-sea-900 ring-1 ring-slate-300 hover:ring-teal-600">{t.travel.sections[s]}</a>
        ))}
      </nav>
      <TravelAlerts locale={locale} t={t} />
      <TrainBoard locale={locale} t={t} />
      <FerryTimes locale={locale} t={t} />
      <TrafficCameraLink locale={locale} t={t} />
      <LiveBusMap locale={locale} t={t} />
      <BusRouteList locale={locale} t={t} />
      <StopFinder locale={locale} t={t} />
      <OperatorList locale={locale} t={t} />
      <TravelLinks locale={locale} t={t} />
    </div>
  );
}

function TravelAlerts({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase()!;
  const [items, setItems] = useState<UpdateItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    // A failed load must never read as "no alerts" (for example when offline).
    void supabase.rpc("updates_list", { p_kind: "alert", p_limit: 10 }).then(({ data, error }) => {
      setFailed(Boolean(error));
      setItems((data ?? []) as UpdateItem[]);
    });
  }, [supabase]);
  return (
    <section id="alerts" className={sectionCard} aria-labelledby="travel-alerts-heading">
      <h2 id="travel-alerts-heading" className="text-xl font-bold text-sea-900">{t.travel.sections.alerts}</h2>
      <BridgeAlerts locale={locale} t={t} />
      {items === null ? <p className="mt-3 text-slate-600">{t.travel.loading}</p> : failed ? (
        <p className="mt-3 font-semibold text-alert-700" data-travel-alerts="failed">{t.travel.alertsFailed}</p>
      ) : items.length === 0 ? (
        <p className="mt-3 text-slate-700" data-travel-alerts="none">{t.travel.alertsNone}</p>
      ) : (
        <ul className="mt-3 space-y-3">{items.map((i) => <UpdateCard key={i.id} item={i} t={t} locale={locale} />)}</ul>
      )}
    </section>
  );
}

function TrainBoard({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase()!;
  const tr = t.travel.trains;
  const [stations, setStations] = useState<RailStation[]>([]);
  const [crs, setCrs] = useState("");
  const [board, setBoard] = useState<Board | null | undefined>(undefined);
  const [staleAfter, setStaleAfter] = useState(300);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    void supabase.from("rail_stations").select("crs, name_en, name_cy, on_island, sort").order("sort").then(({ data }) => {
      const list = (data ?? []) as RailStation[];
      setStations(list);
      setCrs((c) => c || new URLSearchParams(window.location.search).get("station")?.toUpperCase() || list[0]?.crs || "");
    });
    void supabase.from("site_settings").select("value").eq("key", "travel.rail_stale_seconds").maybeSingle()
      .then(({ data }) => data && setStaleAfter(Number(data.value) || 300));
  }, [supabase]);

  const load = useCallback(async () => {
    if (!crs) return;
    const { data, error } = await supabase.functions.invoke("rail-board", { body: { crs } });
    setBoard(error ? null : (data as Board));
    setNow(Date.now());
  }, [supabase, crs]);
  useEffect(() => {
    setBoard(undefined);
    void load();
    // Refresh every minute while the page is open and visible.
    const timer = setInterval(() => document.visibilityState === "visible" && void load(), 60_000);
    return () => clearInterval(timer);
  }, [load]);

  const state = board === undefined ? null : boardState(board ?? null, now, staleAfter);
  const name = (s: RailStation) => (locale === "cy" && s.name_cy ? s.name_cy : s.name_en);
  return (
    <section id="trains" className={sectionCard} aria-labelledby="trains-heading">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="trains-heading" className="text-xl font-bold text-sea-900">{tr.title}</h2>
        <div className="flex items-end gap-2">
          <label className="block text-sm font-medium" htmlFor="tr-station">
            {tr.station}
            <select id="tr-station" className={inputClass} value={crs} onChange={(e) => setCrs(e.target.value)}>
              {byLabel(stations, (s) => name(s), locale).map((s) => <option key={s.crs} value={s.crs}>{name(s)}</option>)}
            </select>
          </label>
          <button type="button" onClick={() => void load()} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-sea-900 hover:bg-slate-50">
            {tr.refresh}
          </button>
        </div>
      </div>
      <div className="mt-4 flex flex-col items-start gap-3 rounded-lg bg-sea-100 p-3 sm:flex-row sm:items-center" data-train-booking>
        <a href={trainBookingUrl[locale]} target="_blank" rel="noopener noreferrer" className="shrink-0 rounded-md bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800">
          {tr.book}<span className="sr-only"> {tr.newTab}</span>
        </a>
        <p className="text-sm text-slate-700">{tr.bookNote}</p>
      </div>
      {state === null && <p className="mt-3 text-slate-600">{t.travel.loading}</p>}
      {state === "unavailable" && (
        <p className="mt-3 rounded-lg bg-slate-100 p-3 text-slate-700" data-board="unavailable">
          <span className="mr-2 rounded bg-slate-700 px-1.5 py-0.5 text-xs font-semibold text-white">{t.travel.status.unavailable}</span>
          {tr.unavailable}
        </p>
      )}
      {board && state && state !== "unavailable" && (
        <div className="mt-3" data-board={state}>
          <p className={`text-sm ${state === "stale" ? "rounded-lg bg-amber-100 p-2 font-semibold text-amber-900" : "text-slate-600"}`}>
            {state === "live" && <span className="mr-2 rounded bg-teal-700 px-1.5 py-0.5 text-xs font-semibold text-white">{t.travel.status.live}</span>}
            {format(state === "live" ? tr.live : tr.stale, { source: board.source, time: clockTime(board.generated_at!) })}
          </p>
          {board.messages.length > 0 && (
            <div className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-semibold">{tr.messages}</p>
              <ul className="mt-1 list-disc pl-5">{board.messages.map((m, i) => <li key={i}>{m}</li>)}</ul>
            </div>
          )}
          {board.departures.length === 0 ? <p className="mt-3 text-slate-700">{tr.none}</p> : (
            <ul className="mt-3 divide-y divide-slate-100">
              {board.departures.map((d, i) => (
                <li key={i} className="grid grid-cols-[4rem_1fr_auto] gap-x-3 py-3" data-departure>
                  <span className="text-lg font-bold tabular-nums text-sea-900">{d.scheduled}</span>
                  <span>
                    <span className="block font-semibold text-sea-900">{d.destination}{d.via && <span className="font-normal text-slate-600"> {d.via}</span>}</span>
                    {d.calling_at.length > 0 && <span className="block text-sm text-slate-600">{format(tr.callingAt, { stops: d.calling_at.join(", ") })}</span>}
                    {d.reason && <span className="block text-sm text-alert-700">{d.reason}</span>}
                    {d.operator && <span className="block text-xs text-slate-500">{d.operator}</span>}
                  </span>
                  <span className="text-right text-sm">
                    <span className={`block font-semibold ${d.cancelled ? "text-alert-700" : d.delayed ? "text-amber-900" : "text-teal-800"}`}>
                      {d.cancelled ? tr.cancelled : d.expected === "On time" ? tr.onTime : d.expected === "Delayed" ? tr.delayed : `${tr.expected} ${d.expected}`}
                    </span>
                    {d.platform && <span className="block text-slate-600">{tr.platform} {d.platform}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

const pageSize = 40;

function StopFinder({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase()!;
  const b = t.travel.buses;
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [mode, setMode] = useState<StopMode | "">("");
  const [view, setView] = useState<ListOrMap>("list");
  const [rows, setRows] = useState<StopCard[] | null>(null);
  const [total, setTotal] = useState(0);
  useEffect(() => {
    const h = setTimeout(() => setDebounced(query), 250);
    return () => clearTimeout(h);
  }, [query]);
  async function load(offset: number) {
    const { data } = await supabase.rpc("stops_search", { p_query: debounced || null, p_mode: mode || null, p_limit: pageSize, p_offset: offset });
    const r = (data ?? { total: 0, rows: [] }) as { total: number; rows: StopCard[] };
    setTotal(r.total);
    setRows((prev) => (offset ? [...(prev ?? []), ...r.rows] : r.rows));
  }
  const idle = !debounced.trim() && !mode;
  useEffect(() => {
    setRows(null);
    if (!idle) void load(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, debounced, mode]);

  return (
    <section id="buses" className={sectionCard} aria-labelledby="stops-heading">
      <h2 id="stops-heading" className="text-xl font-bold text-sea-900">{b.title}</h2>
      <div className="mt-3"><ViewToggle view={view} onChange={setView} t={t} /></div>
      <div className="mt-3 grid gap-3 sm:grid-cols-[2fr_1fr]">
        <label className="block text-sm font-medium" htmlFor="st-q">
          {b.search}
          <input id="st-q" type="search" className={inputClass} value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
        </label>
        <label className="block text-sm font-medium" htmlFor="st-mode">
          {b.mode}
          <select id="st-mode" className={inputClass} value={mode} onChange={(e) => setMode(e.target.value as StopMode | "")}>
            <option value="">{b.modes.all}</option>
            {byLabel(stopModes, (m) => b.modes[m], locale).map((m) => <option key={m} value={m}>{b.modes[m]}</option>)}
          </select>
        </label>
      </div>
      {view === "map" ? <div className="mt-4"><StopMap query={debounced} mode={mode} locale={locale} t={t} /></div> : idle ? <p className="mt-3 text-slate-600" data-stops-prompt>{b.prompt}</p> : rows === null ? <p className="mt-3 text-slate-600">{t.travel.loading}</p> : rows.length === 0 ? (
        <p className="mt-3 text-slate-700">{b.none}</p>
      ) : (
        <>
          <p className="mt-3 text-sm text-slate-600" aria-live="polite">{total === 1 ? b.countOne : format(b.count, { count: total })}</p>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">
            {rows.map((s) => (
              <li key={s.id}>
                <Link href={`${href(locale, "stop")}?id=${s.id}`} data-stop={s.mode}
                  className="block rounded-lg p-3 ring-1 ring-slate-200 hover:ring-teal-600 focus-visible:ring-2 focus-visible:ring-teal-600">
                  <span className="block font-semibold text-sea-900">{stopLabel(s, locale)}</span>
                  <span className="block text-sm text-slate-600">
                    {[b.modeOne[s.mode], s.street, s.community && localName(s.community, locale)].filter(Boolean).join(" · ")}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {rows.length < total && (
            <button type="button" onClick={() => void load(rows.length)} className="mt-3 rounded-md border border-slate-300 bg-white px-4 py-2 font-semibold text-sea-900 hover:bg-slate-50">
              {b.more}
            </button>
          )}
        </>
      )}
      <p className="mt-3 text-xs text-slate-500">{b.source}</p>
    </section>
  );
}

function TravelLinks({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase()!;
  const l = t.travel.links;
  const [links, setLinks] = useState<TravelLink[] | null>(null);
  useEffect(() => {
    void supabase.from("travel_links").select("id, category, title_en, title_cy, description_en, description_cy, url").order("category").order("sort")
      .then(({ data }) => setLinks((data ?? []) as TravelLink[]));
  }, [supabase]);
  const groups = Object.keys(l.categories).filter((c) => c !== "traffic_camera" && c !== "webcam").map((c) => ({ c: c as TravelLink["category"], items: (links ?? []).filter((x) => x.category === c) })).filter((g) => g.items.length);
  return (
    <section id="links" className={sectionCard} aria-labelledby="links-heading">
      <h2 id="links-heading" className="text-xl font-bold text-sea-900">{l.title}</h2>
      {links === null ? <p className="mt-3 text-slate-600">{t.travel.loading}</p> : groups.length === 0 ? <p className="mt-3 text-slate-700">{l.none}</p> : (
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          {groups.map((g) => (
            <div key={g.c}>
              <h3 className="font-semibold text-sea-900">{l.categories[g.c]}</h3>
              <ul className="mt-1 space-y-2">
                {g.items.map((x) => (
                  <li key={x.id} data-link={g.c}>
                    <a href={x.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-teal-700 underline">
                      {(locale === "cy" && x.title_cy) || x.title_en}<span className="sr-only"> (opens in a new tab)</span>
                    </a>
                    {((locale === "cy" && x.description_cy) || x.description_en) && (
                      <span className="block text-sm text-slate-600">{(locale === "cy" && x.description_cy) || x.description_en}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

const row = "grid gap-1 border-t border-slate-100 py-3 sm:grid-cols-[11rem_1fr]";

/** One stop or station: details, directions, timetable link and stops nearby. */
export function StopPage({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const id = useSearchParams().get("id");
  const sp = t.travel.stop;
  const [s, setS] = useState<StopDetail | null | undefined>(undefined);
  const [stations, setStations] = useState<RailStation[]>([]);
  useEffect(() => {
    if (!supabase || !id) return setS(null);
    setS(undefined);
    void supabase.rpc("stop_page", { p_id: id }).then(({ data }) => setS((data as StopDetail | null) ?? null));
    void supabase.from("rail_stations").select("crs, name_en, name_cy, on_island, sort").then(({ data }) => setStations((data ?? []) as RailStation[]));
  }, [supabase, id]);

  usePageMeta({ locale, path: "stop", param: "id", value: id, title: s && stopLabel(s, locale) });

  if (!supabase) return <Notice tone="info">{t.travel.unavailable}</Notice>;
  if (s === undefined) return <p className="text-slate-600">{t.travel.loading}</p>;
  const back = <Link href={href(locale, "travel")} className="text-sm font-semibold text-teal-700 underline">← {sp.back}</Link>;
  if (s === null) return <div className="space-y-4">{back}<Notice tone="info">{sp.notFound}</Notice></div>;
  const station = stationFor(s, stations);
  return (
    <div className="space-y-4">
      {back}
      <article className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-slate-200 sm:p-6">
        <span className="rounded bg-sea-100 px-1.5 py-0.5 text-xs font-semibold text-sea-900">{t.travel.buses.modeOne[s.mode]}</span>
        <h1 className="mt-2 text-3xl font-bold text-sea-900">{stopLabel(s, locale)}</h1>
        {s.community && (
          <Link href={`${href(locale, "community")}?slug=${s.community.slug}`} className="text-teal-700 underline">{localName(s.community, locale)}</Link>
        )}
        <dl className="mt-4">
          {s.street && <div className={row}><dt className="font-semibold">{sp.street}</dt><dd>{s.street}</dd></div>}
          {s.landmark && <div className={row}><dt className="font-semibold">{sp.landmark}</dt><dd>{s.landmark}</dd></div>}
          {s.naptan_code && <div className={row}><dt className="font-semibold">{sp.code}</dt><dd>{s.naptan_code}</dd></div>}
          {s.bearing && <div className={row}><dt className="font-semibold">{sp.facingLabel}</dt><dd>{format(sp.facing, { direction: sp.directions[s.bearing] })}</dd></div>}
          <div className={row}>
            <dt className="font-semibold">{sp.map}</dt>
            <dd><a href={directionsLink(s.lat, s.lon)} target="_blank" rel="noopener noreferrer" className="font-semibold text-teal-700 underline">{sp.map}</a></dd>
          </div>
        </dl>
        <div className="mt-4 space-y-2">
          {station ? (
            <Link href={`${href(locale, "travel")}?station=${station.crs}#trains`} className="inline-block rounded-md bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800" data-station-link>
              {sp.trainBoard}
            </Link>
          ) : s.mode === "bus" && (
            <>
              <a href="https://www.traveline.cymru/" target="_blank" rel="noopener noreferrer" className="inline-block rounded-md bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800">
                {sp.timetable}<span className="sr-only"> (opens in a new tab)</span>
              </a>
              <Link href={`${href(locale, "travel")}#live`} className="ml-3 inline-block font-semibold text-teal-700 underline" data-live-link>{sp.liveMap}</Link>
            </>
          )}
        </div>
      </article>
      {s.mode === "bus" && <StopRoutes code={s.atco_code} locale={locale} t={t} />}
      {s.nearby.length > 0 && (
        <section className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-slate-200" aria-labelledby="nearby-stops">
          <h2 id="nearby-stops" className="text-lg font-bold text-sea-900">{sp.nearby}</h2>
          <ul className="mt-2 space-y-1">
            {s.nearby.map((n) => (
              <li key={n.id}>
                <Link href={`${href(locale, "stop")}?id=${n.id}`} className="text-teal-700 underline">{stopLabel(n, locale)}</Link>
                <span className="text-sm text-slate-600"> · {t.travel.buses.modeOne[n.mode]} · {distanceLabel(n.distance_m, t.places.place)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="text-xs text-slate-500">{t.travel.buses.source} · {format(sp.checked, { date: formatDay(s.checked_at, locale) })}</p>
    </div>
  );
}
