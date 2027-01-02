"use client";

import { useCallback, useEffect, useState } from "react";
import { busStopNow, loadLiveStops, loadRoutes, type LiveStop, type RouteSummary } from "@/lib/bus-routes";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { getSupabase } from "@/lib/supabase/client";
import { busesToShow, type BusFeed, type LiveBus } from "@/lib/travel";

/** Live bus positions, refreshed every 30 seconds while the page is visible, with their age limits. */
export function useLiveBuses() {
  const supabase = getSupabase();
  const [feed, setFeed] = useState<BusFeed | null | undefined>(undefined);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [limits, setLimits] = useState({ live: 120, max: 300 });
  const [tiles, setTiles] = useState<{ url: string; attribution: string } | null>(null);

  useEffect(() => {
    if (!supabase) return setTiles({ url: "", attribution: "" });
    void supabase.from("site_settings").select("key, value")
      .in("key", ["travel.bus_live_seconds", "travel.bus_max_age_seconds", "map.tile_url", "map.attribution"])
      .then(({ data }) => {
        const v = Object.fromEntries((data ?? []).map((r) => [r.key, r.value]));
        setLimits({ live: Number(v["travel.bus_live_seconds"]) || 120, max: Number(v["travel.bus_max_age_seconds"]) || 300 });
        setTiles(typeof v["map.tile_url"] === "string" ? { url: v["map.tile_url"], attribution: String(v["map.attribution"] ?? "") } : { url: "", attribution: "" });
      });
  }, [supabase]);

  const load = useCallback(async () => {
    if (!supabase) return setFeed(null);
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

  return { feed, fetchedAt, now, limits, tiles, load, shown: busesToShow(feed ?? null, now, limits.live, limits.max) };
}

/** The routes we have timetables for, and words for the stop each bus is at or near ("" when not known). */
export function useBusStops(locale: Locale, t: Dictionary) {
  const [routes, setRoutes] = useState<RouteSummary[]>([]);
  const [stops, setStops] = useState<LiveStop[]>([]);
  useEffect(() => {
    void Promise.all([loadRoutes().catch(() => null), loadLiveStops().catch(() => null)])
      .then(([r, s]) => { setRoutes(r?.routes ?? []); setStops(s ?? []); });
  }, []);
  const where = ({ bus, live }: { bus: LiveBus; live: boolean }) => {
    const s = busStopNow(bus, live, stops, routes, locale);
    return s ? format(s.at ? t.travel.live.atStop : t.travel.live.nearStop, { stop: s.stop }) : "";
  };
  return { routes, where, stopsReady: stops.length > 0 };
}

export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
