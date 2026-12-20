"use client";

import "leaflet/dist/leaflet.css";
import type { LayerGroup, Map as LeafletMap } from "leaflet";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";
import { ageParts, busesToShow, type BusFeed, type LiveBus } from "@/lib/travel";

interface Operator { id: string; name: string; name_cy: string | null; noc: string }

const timeOf = (iso: string, locale: Locale) =>
  new Date(iso).toLocaleTimeString(locale === "cy" ? "cy-GB" : "en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** The island's middle and a zoom that fits it on a phone. */
const centre: [number, number] = [53.28, -4.38];

/** Live bus positions on a map, each with the time the bus reported it. */
export function LiveBusMap({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase()!;
  const l = t.travel.live;
  const [feed, setFeed] = useState<BusFeed | null | undefined>(undefined);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [limits, setLimits] = useState({ live: 120, max: 300 });
  const [tiles, setTiles] = useState<{ url: string; attribution: string } | null>(null);
  const [operators, setOperators] = useState<Operator[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const map = useRef<{ map: LeafletMap; layer: LayerGroup; L: typeof import("leaflet") } | null>(null);

  useEffect(() => {
    void supabase.from("site_settings").select("key, value")
      .in("key", ["travel.bus_live_seconds", "travel.bus_max_age_seconds", "map.tile_url", "map.attribution"])
      .then(({ data }) => {
        const v = Object.fromEntries((data ?? []).map((r) => [r.key, r.value]));
        setLimits({ live: Number(v["travel.bus_live_seconds"]) || 120, max: Number(v["travel.bus_max_age_seconds"]) || 300 });
        setTiles(typeof v["map.tile_url"] === "string" ? { url: v["map.tile_url"], attribution: String(v["map.attribution"] ?? "") } : { url: "", attribution: "" });
      });
    void supabase.from("transport_operators").select("id, name, name_cy, noc").not("noc", "is", null)
      .then(({ data }) => setOperators((data ?? []) as Operator[]));
  }, [supabase]);

  const load = useCallback(async () => {
    const { data, error } = await supabase.functions.invoke("bus-positions", { body: {} });
    if (!error) setFetchedAt(Date.now());
    // A failed refresh keeps the last answer; its positions age and drop off on their own.
    setFeed((old) => (error ? (old ?? null) : (data as BusFeed)));
    setNow(Date.now());
  }, [supabase]);
  useEffect(() => {
    void load();
    const refresh = setInterval(() => document.visibilityState === "visible" && void load(), 30_000);
    const tick = setInterval(() => setNow(Date.now()), 10_000);
    return () => { clearInterval(refresh); clearInterval(tick); };
  }, [load]);

  const shown = busesToShow(feed ?? null, now, limits.live, limits.max);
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
      if (tiles.url) L.tileLayer(tiles.url, { attribution: escape(tiles.attribution), maxZoom: 18 }).addTo(m);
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
        html: `<span class="bus-marker ${v.live ? "bus-live" : "bus-seen"}" data-bus-marker="${escape(v.bus.line)}">${escape(v.bus.line)}</span>`,
        iconSize: [36, 22],
        iconAnchor: [18, 11],
      });
      const status = format(v.live ? l.reported : l.lastSeen, { age: ageText(v.age) });
      m.L.marker([v.bus.lat, v.bus.lon], { icon, title: title(v.bus), keyboard: true })
        .bindPopup(`<strong>${escape(title(v.bus))}</strong><br>${escape(opName(v.bus.operator))}<br>${escape(status)}`)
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
            <p className="rounded-lg bg-amber-100 p-2 text-sm font-semibold text-amber-900">{format(l.stale, { time: timeOf(feed.generated_at!, locale) })}</p>
          ) : (
            <p className="text-sm text-slate-600">
              {format(shown.length === 1 ? l.countOne : l.count, { count: shown.length })}
              {fetchedAt && <> · {format(l.checked, { time: timeOf(new Date(fetchedAt).toISOString(), locale) })}</>}
            </p>
          )}
          <div ref={box} role="region" aria-label={l.mapLabel} className="h-80 w-full overflow-hidden rounded-lg bg-slate-100 ring-1 ring-slate-200 sm:h-96" data-bus-map />
          {shown.length === 0 ? (
            <p className="text-slate-700" data-bus-none>{format(l.none, { minutes: Math.round(limits.max / 60) })}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {shown.map((v) => {
                const o = op(v.bus.operator);
                return (
                  <li key={`${v.bus.operator}:${v.bus.vehicle}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2" data-bus={v.bus.line}>
                    <span className={`bus-marker ${v.live ? "bus-live" : "bus-seen"}`}>{v.bus.line}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-sea-900">{v.bus.destination ? format(l.to, { destination: v.bus.destination }) : format(l.line, { line: v.bus.line })}</span>
                      <span className="block text-sm text-slate-600">
                        {o ? <Link href={`${href(locale, "operator")}?id=${o.id}`} className="underline">{opName(v.bus.operator)}</Link> : opName(v.bus.operator)}
                      </span>
                    </span>
                    <span className={`text-sm ${v.live ? "font-semibold text-teal-800" : "text-slate-600"}`} data-bus-age={v.live ? "live" : "seen"}>
                      {v.live && <span className="mr-1.5 rounded bg-teal-700 px-1.5 py-0.5 text-xs font-semibold text-white">{t.travel.status.live}</span>}
                      {format(v.live ? l.reported : l.lastSeen, { age: ageText(v.age) })}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="text-xs text-slate-500">{l.coverage} {format(l.source, { source: feed.source })}</p>
        </div>
      )}
    </section>
  );
}
