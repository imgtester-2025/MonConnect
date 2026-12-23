"use client";

import "leaflet/dist/leaflet.css";
import type { LayerGroup, Map as LeafletMap } from "leaflet";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { BoardPanel, boardText, busColumns } from "@/components/travel/board";
import { escapeHtml, useLiveBuses } from "@/components/travel/live-buses";
import { loadRoutes, onRoute, type RouteSummary } from "@/lib/bus-routes";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";
import { ageParts, type LiveBus } from "@/lib/travel";

interface Operator { id: string; name: string; name_cy: string | null; noc: string }

const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
/** The island's middle and a zoom that fits it on a phone. */
const centre: [number, number] = [53.28, -4.38];

/** Live bus positions on a map, each with the time the bus reported it. */
export function LiveBusMap({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase()!;
  const l = t.travel.live;
  const { feed, fetchedAt, now, limits, tiles, load, shown } = useLiveBuses();
  const [operators, setOperators] = useState<Operator[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const map = useRef<{ map: LeafletMap; layer: LayerGroup; L: typeof import("leaflet") } | null>(null);

  useEffect(() => {
    void supabase.from("transport_operators").select("id, name, name_cy, noc").not("noc", "is", null)
      .then(({ data }) => setOperators((data ?? []) as Operator[]));
  }, [supabase]);

  // Lines we have a timetable for link to their route page.
  const [routes, setRoutes] = useState<RouteSummary[]>([]);
  useEffect(() => { loadRoutes().then((r) => setRoutes(r?.routes ?? []), () => {}); }, []);

  const live = feed?.status === "live";
  const stale = live && feed.generated_at !== null && now - Date.parse(feed.generated_at) > 90_000;
  const op = (code: string) => operators.find((o) => o.noc === code);
  const opName = (code: string) => {
    const o = op(code);
    return o ? (locale === "cy" && o.name_cy ? o.name_cy : o.name) : format(l.operatorCode, { code });
  };
  const ageText = (s: number) => { const a = ageParts(s); return format(l.ago[a.unit], { n: a.n }); };
  const title = (b: LiveBus) => `${format(l.line, { line: b.line })}${b.destination ? ` ${format(l.to, { destination: b.destination })}` : ""}`;

  // The map is made once, when the section first has positions to show.
  const hasMap = live && tiles !== null;
  useEffect(() => {
    if (!hasMap || !box.current || map.current) return;
    let cancelled = false;
    void import("leaflet").then((L) => {
      if (cancelled || !box.current) return;
      const m = L.map(box.current, { center: centre, zoom: 10, scrollWheelZoom: false });
      if (tiles.url) L.tileLayer(tiles.url, { attribution: escapeHtml(tiles.attribution), maxZoom: 18 }).addTo(m);
      map.current = { map: m, layer: L.layerGroup().addTo(m), L };
      setReady(true);
    });
    return () => { cancelled = true; };
  }, [hasMap, tiles]);
  useEffect(() => () => { map.current?.map.remove(); map.current = null; }, []);

  // Markers follow the list exactly: same buses, same ages.
  const markerKey = shown.map((v) => `${v.bus.operator}:${v.bus.vehicle}:${v.bus.lat}:${v.bus.lon}:${v.live}:${Math.floor(v.age / 60)}`).join("|") + locale;
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    m.layer.clearLayers();
    for (const v of shown) {
      const icon = m.L.divIcon({
        className: "",
        html: `<span class="bus-marker ${v.live ? "bus-live" : "bus-seen"}" data-bus-marker="${escapeHtml(v.bus.line)}">${escapeHtml(v.bus.line)}</span>`,
        iconSize: [36, 22],
        iconAnchor: [18, 11],
      });
      const status = format(v.live ? l.reported : l.lastSeen, { age: ageText(v.age) });
      m.L.marker([v.bus.lat, v.bus.lon], { icon, title: title(v.bus), keyboard: true })
        .bindPopup(`<strong>${escapeHtml(title(v.bus))}</strong><br>${escapeHtml(opName(v.bus.operator))}<br>${escapeHtml(status)}`)
        .addTo(m.layer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markerKey, ready]);

  return (
    <section id="live" className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:p-6" aria-labelledby="live-heading">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="live-heading" className="text-xl font-bold text-sea-900">{l.title}</h2>
        <button type="button" onClick={() => void load()} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-sea-900 hover:bg-slate-50">
          {l.refresh}
        </button>
      </div>
      <p className="mt-1 text-sm text-slate-600">{l.intro}</p>
      {feed === undefined && <p className="mt-3 text-slate-600">{t.travel.loading}</p>}
      {feed !== undefined && !live && (
        <p className="mt-3 rounded-lg bg-slate-100 p-3 text-slate-700" data-bus-live="unavailable">
          <span className="mr-2 rounded bg-slate-700 px-1.5 py-0.5 text-xs font-semibold text-white">{t.travel.status.unavailable}</span>
          {l.unavailable}{" "}
          <a href="https://www.traveline.cymru/" target="_blank" rel="noopener noreferrer" className="font-semibold text-teal-700 underline">
            Traveline Cymru<span className="sr-only"> (opens in a new tab)</span>
          </a>
        </p>
      )}
      {live && (
        <div className="mt-3 space-y-3" data-bus-live={stale ? "stale" : "live"}>
          {stale ? (
            <p className="rounded-lg bg-amber-100 p-2 text-sm font-semibold text-amber-900">{format(l.stale, { time: timeOf(feed.generated_at!) })}</p>
          ) : shown.length === 0 && (
            <p className="text-sm text-slate-600">
              {format(l.count, { count: shown.length })}
              {fetchedAt && <> · {format(l.checked, { time: timeOf(new Date(fetchedAt).toISOString()) })}</>}
            </p>
          )}
          <div ref={box} role="region" aria-label={l.mapLabel} className="h-80 w-full overflow-hidden rounded-lg bg-slate-100 ring-1 ring-slate-200 sm:h-96" data-bus-map />
          {shown.length === 0 ? (
            <p className="text-slate-700" data-bus-none>{format(l.none, { minutes: Math.round(limits.max / 60) })}</p>
          ) : (
            <BoardPanel title={l.boardTitle} now={now} columns={busColumns} head={[l.route, l.towards, l.position]}
              note={<>{!stale && <span className="mr-2 rounded bg-mint-300 px-1.5 py-0.5 text-xs font-bold text-sea-950">{t.travel.status.live}</span>}{format(shown.length === 1 ? l.countOne : l.count, { count: shown.length })}{fetchedAt && ` · ${format(l.checked, { time: timeOf(new Date(fetchedAt).toISOString()) })}`}</>}>
              {shown.map((v) => {
                const o = op(v.bus.operator);
                const route = routes.find((r) => onRoute(v.bus, r));
                const name = v.bus.destination ?? format(l.line, { line: v.bus.line });
                return (
                  <li key={`${v.bus.operator}:${v.bus.vehicle}`} className={`board-row grid grid-cols-[4.25rem_1fr] items-start gap-x-3 py-3 sm:gap-x-4 ${busColumns}`} data-bus={v.bus.line}>
                    <span className={`${boardText} text-3xl leading-8 text-sun-400`}><span className="sr-only">{l.route} </span>{v.bus.line}</span>
                    <span className="min-w-0">
                      <span className={`${boardText} block text-3xl leading-8 text-sun-400`}>
                        {route ? <Link href={`${href(locale, "bus-route")}?id=${route.id}`} className="underline decoration-1 underline-offset-4" data-bus-route={route.id}>{name}</Link> : name}
                      </span>
                      <span className="block text-sm text-sea-100">
                        {o ? <Link href={`${href(locale, "operator")}?id=${o.id}`} className="underline">{opName(v.bus.operator)}</Link> : opName(v.bus.operator)}
                      </span>
                    </span>
                    <span className={`col-start-2 mt-1 text-base sm:col-start-3 sm:mt-0 sm:text-right sm:leading-8 ${v.live ? "font-semibold text-mint-300" : "text-sea-100"}`} data-bus-age={v.live ? "live" : "seen"}>
                      {format(v.live ? l.reported : l.lastSeen, { age: ageText(v.age) })}
                    </span>
                  </li>
                );
              })}
            </BoardPanel>
          )}
          <p className="text-xs text-slate-500">{l.coverage} {format(l.source, { source: feed.source })}</p>
        </div>
      )}
    </section>
  );
}
