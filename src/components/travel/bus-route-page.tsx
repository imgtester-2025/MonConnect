"use client";

import "leaflet/dist/leaflet.css";
import type { LayerGroup, Map as LeafletMap } from "leaflet";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import { formatDay } from "@/components/marketplace/shared";
import { endsLabel } from "@/components/travel/bus-routes";
import { escapeHtml, useBusStops, useLiveBuses } from "@/components/travel/live-buses";
import { usePageMeta } from "@/components/use-page-meta";
import { clock, islandNow, journeysFrom, loadRoute, onRoute, placeName, stopsOf, type BusRoute, type Direction, type Journey } from "@/lib/bus-routes";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { ageParts } from "@/lib/travel";

const card = "rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:p-6";

/** One bus route: its map with live buses, and the published timetable from any of its stops. */
export function BusRoutePage({ locale, t }: { locale: Locale; t: Dictionary }) {
  const tr = t.travel.routes;
  const params = useSearchParams();
  const id = params.get("id");
  const wantedStop = params.get("stop");
  const [route, setRoute] = useState<BusRoute | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [dir, setDir] = useState(0);
  useEffect(() => {
    setFailed(false);
    if (!id) return setRoute(null);
    setRoute(undefined);
    loadRoute(id).then((r) => {
      // Open on the direction that has buses from the stop the visitor came from.
      const at = r && wantedStop ? r.directions.findIndex((d) => d.patterns.some((p) => p.stops.slice(0, -1).includes(wantedStop))) : 0;
      setDir(Math.max(0, at));
      setRoute(r);
    }, () => { setFailed(true); setRoute(null); });
  }, [id, wantedStop]);

  const heading = route && `${format(tr.line, { line: route.line })}: ${endsLabel(route.directions[0], t, locale)}`;
  usePageMeta({ locale, path: "bus-route", param: "id", value: id, title: failed ? undefined : heading });

  const back = <Link href={`${href(locale, "travel")}#routes`} className="text-sm font-semibold text-teal-700 underline">← {tr.back}</Link>;
  if (route === undefined) return <p className="text-slate-600">{t.travel.loading}</p>;
  if (route === null) return <div className="space-y-4">{back}<Notice tone="info">{failed ? tr.failed : tr.notFound}</Notice></div>;
  const direction = route.directions[dir];
  return (
    <div className="space-y-4" data-route-page={route.id}>
      {back}
      <header className={card}>
        <h1 className="flex flex-wrap items-center gap-3 text-3xl font-bold text-sea-900">
          {format(tr.line, { line: route.line })}
          <span className="text-xl font-semibold">{endsLabel(route.directions[0], t, locale)}</span>
        </h1>
        <p className="mt-1 text-slate-600">{route.operator}</p>
        {route.directions.length > 1 && (
          <fieldset className="mt-4">
            <legend className="text-sm font-medium">{tr.direction}</legend>
            <div className="mt-1 flex flex-wrap gap-2">
              {route.directions.map((d, i) => (
                <label key={d.id} className={`cursor-pointer rounded-full px-4 py-2 text-sm font-semibold ring-1 focus-within:ring-2 focus-within:ring-teal-600 ${i === dir ? "bg-teal-700 text-white ring-teal-700" : "bg-white text-sea-900 ring-slate-300"}`}>
                  <input type="radio" name="direction" className="sr-only" checked={i === dir} onChange={() => setDir(i)} />
                  {endsLabel(d, t, locale)}
                </label>
              ))}
            </div>
          </fieldset>
        )}
      </header>
      <RouteMap route={route} direction={direction} locale={locale} t={t} />
      <Timetable key={direction.id} route={route} direction={direction} wantedStop={wantedStop} locale={locale} t={t} />
      <p className="text-xs text-slate-500">{format(tr.source, { date: formatDay(route.published, locale) })}</p>
    </div>
  );
}

function RouteMap({ route, direction, locale, t }: { route: BusRoute; direction: Direction; locale: Locale; t: Dictionary }) {
  const tr = t.travel.routes;
  const l = t.travel.live;
  const { feed, tiles, shown } = useLiveBuses();
  const { where, stopsReady } = useBusStops(locale, t);
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<{ map: LeafletMap; line: LayerGroup; buses: LayerGroup; L: typeof import("leaflet") } | null>(null);
  const [ready, setReady] = useState(false);
  const buses = shown.filter((v) => onRoute(v.bus, route));
  const straight = direction.patterns.some((p) => !p.path);

  useEffect(() => {
    if (!tiles || !box.current || map.current) return;
    let cancelled = false;
    void import("leaflet").then((L) => {
      if (cancelled || !box.current) return;
      const m = L.map(box.current, { center: [53.28, -4.38], zoom: 10, scrollWheelZoom: false });
      if (tiles.url) L.tileLayer(tiles.url, { attribution: escapeHtml(tiles.attribution), maxZoom: 18 }).addTo(m);
      map.current = { map: m, line: L.layerGroup().addTo(m), buses: L.layerGroup().addTo(m), L };
      setReady(true);
    });
    return () => { cancelled = true; };
  }, [tiles]);
  useEffect(() => () => { map.current?.map.remove(); map.current = null; }, []);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    m.line.clearLayers();
    const all: [number, number][] = [];
    for (const p of direction.patterns) {
      const points = p.path ?? p.stops.map((s): [number, number] => [route.stops[s][1], route.stops[s][2]]);
      all.push(...points);
      m.L.polyline(points, { color: "#0f766e", weight: 4, opacity: 0.75, dashArray: p.path ? undefined : "2 8" }).addTo(m.line);
    }
    for (const s of stopsOf(direction)) {
      const [name, lat, lon] = route.stops[s];
      m.L.circleMarker([lat, lon], { radius: 5, color: "#0b3b4a", weight: 2, fillColor: "#fff", fillOpacity: 1 }).bindTooltip(escapeHtml(name)).addTo(m.line);
    }
    m.map.fitBounds(m.L.latLngBounds(all), { padding: [20, 20] });
  }, [ready, route, direction]);

  const busKey = buses.map((v) => `${v.bus.vehicle}:${v.bus.lat}:${v.bus.lon}:${v.live}:${Math.floor(v.age / 60)}`).join("|");
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    m.buses.clearLayers();
    for (const v of buses) {
      const a = ageParts(v.age);
      const status = format(v.live ? l.reported : l.lastSeen, { age: format(l.ago[a.unit], { n: a.n }) });
      const stop = where(v);
      const to = v.bus.destination ? ` ${format(l.to, { destination: v.bus.destination })}` : "";
      m.L.marker([v.bus.lat, v.bus.lon], {
        title: `${format(l.line, { line: v.bus.line })}${to}`, zIndexOffset: 1000,
        icon: m.L.divIcon({ className: "", iconSize: [36, 22], iconAnchor: [18, 11], html: `<span class="bus-marker ${v.live ? "bus-now" : "bus-seen"}" data-bus-marker="${escapeHtml(v.bus.line)}">${escapeHtml(v.bus.line)}</span>` }),
      }).bindPopup(`<strong>${escapeHtml(`${format(l.line, { line: v.bus.line })}${to}`)}</strong><br>${stop ? `${escapeHtml(stop)}<br>` : ""}${escapeHtml(status)}`).addTo(m.buses);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busKey, ready, locale, stopsReady]);

  const live = feed?.status === "live";
  return (
    <section className={card} aria-labelledby="route-map-heading">
      <h2 id="route-map-heading" className="text-xl font-bold text-sea-900">{tr.map}</h2>
      {feed !== undefined && (
        <p className="mt-1 text-sm text-slate-700" aria-live="polite" data-route-live={live ? buses.length : "unavailable"}>
          {live && buses.length > 0 && <span className="mr-2 rounded bg-teal-700 px-1.5 py-0.5 text-xs font-semibold text-white">{t.travel.status.live}</span>}
          {!live ? tr.liveOff : buses.length === 0 ? tr.liveNone : buses.length === 1 ? tr.liveOne : format(tr.liveCount, { count: buses.length })}
        </p>
      )}
      <div ref={box} role="region" aria-label={format(tr.mapLabel, { line: route.line })} className="mt-3 h-80 w-full overflow-hidden rounded-lg bg-slate-100 ring-1 ring-slate-200 sm:h-96" data-route-map />
      {straight && <p className="mt-2 text-xs text-slate-500">{tr.straight}</p>}
    </section>
  );
}

function Timetable({ route, direction, wantedStop, locale, t }: { route: BusRoute; direction: Direction; wantedStop: string | null; locale: Locale; t: Dictionary }) {
  const tr = t.travel.routes;
  const stops = useMemo(() => stopsOf(direction), [direction]);
  const [now, setNow] = useState(() => islandNow(Date.now()));
  useEffect(() => {
    const timer = setInterval(() => setNow(islandNow(Date.now())), 30_000);
    return () => clearInterval(timer);
  }, []);
  const [stop, setStop] = useState(wantedStop && stops.includes(wantedStop) ? wantedStop : direction.patterns[0].stops[0]);
  const [date, setDate] = useState(now.date);
  const journeys = useMemo(() => (date ? journeysFrom(route, direction, stop, date) : []), [route, direction, stop, date]);
  const next = date === now.date ? journeys.findIndex((j) => j.at >= now.minutes) : -1;
  const name = (s: string) => route.stops[s][0];
  const ending = (j: Journey) => (j.to.en === name(j.lastStop) ? j.to.en : `${placeName(j.to, locale)}, ${name(j.lastStop)}`);
  return (
    <section className={card} aria-labelledby="times-heading">
      <h2 id="times-heading" className="text-xl font-bold text-sea-900">{format(tr.times, { stop: name(stop) })}</h2>
      <p className="mt-1 text-sm text-slate-600">
        <span className="mr-2 rounded bg-slate-700 px-1.5 py-0.5 text-xs font-semibold text-white">{t.travel.status.scheduled}</span>
        {tr.timetableNote}
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-[2fr_1fr]">
        <label className="block text-sm font-medium" htmlFor="rt-stop">
          {tr.stop}
          <select id="rt-stop" className={inputClass} value={stop} onChange={(e) => setStop(e.target.value)}>
            {stops.map((s) => <option key={s} value={s}>{name(s)}</option>)}
          </select>
        </label>
        <label className="block text-sm font-medium" htmlFor="rt-date">
          {tr.date}
          <input id="rt-date" type="date" className={inputClass} value={date} min={now.date} onChange={(e) => setDate(e.target.value)} />
        </label>
      </div>
      {!date || date < now.date ? <p className="mt-3 text-slate-700">{tr.pastDate}</p> : date > route.until ? (
        <p className="mt-3 rounded-lg bg-amber-100 p-3 text-amber-900" data-times="unpublished">{format(tr.notPublished, { date: formatDay(route.until, locale) })}</p>
      ) : journeys.length === 0 ? <p className="mt-3 text-slate-700" data-times="none">{tr.noTimes}</p> : (
        <ul className="mt-3 divide-y divide-slate-100" data-times={journeys.length}>
          {journeys.map((j, i) => {
            const gone = date === now.date && j.at < now.minutes;
            return (
              <li key={i}>
                <details data-journey={clock(j.at)}>
                  <summary className={`flex cursor-pointer items-center gap-3 py-2 ${gone ? "text-slate-500" : "text-sea-900"}`}>
                    <span className="text-lg font-bold tabular-nums">{clock(j.at)}</span>
                    <span className="min-w-0 flex-1">{format(t.travel.live.to, { destination: ending(j) })}</span>
                    {i === next && <span className="rounded bg-teal-700 px-1.5 py-0.5 text-xs font-semibold text-white" data-next>{tr.next}</span>}
                    {gone && <span className="text-xs">{tr.gone}</span>}
                    <span className="text-sm tabular-nums text-slate-600">{clock(j.calls[j.calls.length - 1].at)}</span>
                  </summary>
                  <ol className="mb-3 ml-2 border-l-2 border-teal-600 pl-4 text-sm">
                    {j.calls.map((c, k) => (
                      <li key={k} className="flex gap-3 py-0.5"><span className="tabular-nums text-slate-600">{clock(c.at)}</span>{name(c.stop)}</li>
                    ))}
                  </ol>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
