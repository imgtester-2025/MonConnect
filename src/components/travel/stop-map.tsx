"use client";

import { useEffect, useMemo, useState } from "react";
import { Notice } from "@/components/auth/field";
import { useMapBasics } from "@/components/live-map/hooks";
import { LiveFinder, type LiveItem } from "@/components/live-map/live-finder";
import { localName } from "@/components/marketplace/shared";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";
import { stopLabel, stopSymbol, type StopCard, type StopMode } from "@/lib/travel";

/** The most the database returns at once. */
const page = 200;

/** Bus stops, stations, taxi ranks and the ferry terminal on a live map, matching the search above it. */
export function StopMap({ query, mode, locale, t }: { query: string; mode: StopMode | ""; locale: Locale; t: Dictionary }) {
  const { towns, tiles } = useMapBasics();
  const [stops, setStops] = useState<StopCard[] | "failed" | null>(null);

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) return setStops("failed");
    let left = false;
    const read = async (offset: number) => {
      const { data, error } = await supabase.rpc("stops_search", { p_query: query || null, p_mode: mode || null, p_limit: page, p_offset: offset });
      if (error) throw error;
      return data as { total: number; rows: StopCard[] };
    };
    void (async () => {
      const first = await read(0);
      const rest = await Promise.all(Array.from({ length: Math.max(0, Math.ceil(first.total / page) - 1) }, (_, i) => read((i + 1) * page)));
      // Rows with the same name can move between pages, so each stop is kept once.
      const all = new Map([first, ...rest].flatMap((r) => r.rows).map((s) => [s.id, s]));
      if (!left) setStops([...all.values()]);
    })().catch(() => { if (!left) setStops("failed"); });
    return () => { left = true; };
  }, [query, mode]);

  const items = useMemo(() => (Array.isArray(stops) ? stops.map((s): LiveItem => ({
    id: s.id, lat: s.lat, lon: s.lon, marker: stopSymbol[s.mode], title: stopLabel(s, locale),
    sub: [t.travel.buses.modeOne[s.mode], s.street, s.community && localName(s.community, locale)].filter(Boolean).join(" · "),
    details: s.bearing && s.mode === "bus" && <p className="text-slate-700">{format(t.travel.stop.facing, { direction: t.travel.stop.directions[s.bearing] })}</p>,
    page: { href: `${href(locale, "stop")}?id=${s.id}`, label: s.mode === "bus" ? t.liveMap.stopPage : t.liveMap.more },
  })) : null), [stops, locale, t]);

  if (stops === "failed") return <Notice tone="error">{t.liveMap.failed}</Notice>;
  return <LiveFinder locale={locale} t={t} items={items} towns={towns} tiles={tiles} text={{ none: t.travel.buses.none }} />;
}
