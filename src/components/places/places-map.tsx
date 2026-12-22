"use client";

import "leaflet/dist/leaflet.css";
import type { LayerGroup, Map as LeafletMap } from "leaflet";
import { useEffect, useRef, useState } from "react";
import type { Dictionary, Locale } from "@/lib/i18n";
import { placeName, placeSymbol, type PlaceCard } from "@/lib/places";
import { href, withBase } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

const centre: [number, number] = [53.28, -4.38];
const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Places as markers. Always shown beside, or as a choice instead of, the same places as a list. */
export function PlacesMap({ places, locale, t }: { places: PlaceCard[]; locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const m = t.explore.map;
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<{ map: LeafletMap; layer: LayerGroup; L: typeof import("leaflet") } | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");

  useEffect(() => {
    if (!supabase) return;
    let cancelled = false;
    void (async () => {
      try {
        const [L, { data }] = await Promise.all([
          import("leaflet"),
          supabase.from("site_settings").select("key, value").in("key", ["map.tile_url", "map.attribution"]),
        ]);
        if (cancelled || !box.current || map.current) return;
        const v = Object.fromEntries((data ?? []).map((r) => [r.key, r.value]));
        if (typeof v["map.tile_url"] !== "string") return setState("failed");
        const made = L.map(box.current, { center: centre, zoom: 10, scrollWheelZoom: false });
        L.tileLayer(v["map.tile_url"], { attribution: escape(String(v["map.attribution"] ?? "")), maxZoom: 18 }).addTo(made);
        map.current = { map: made, layer: L.layerGroup().addTo(made), L };
        setState("ready");
      } catch {
        if (!cancelled) setState("failed");
      }
    })();
    return () => {
      cancelled = true;
      map.current?.map.remove();
      map.current = null;
    };
  }, [supabase]);

  useEffect(() => {
    const c = map.current;
    if (!c || state !== "ready") return;
    c.layer.clearLayers();
    for (const p of places) {
      const name = placeName(p, locale);
      const icon = c.L.divIcon({ className: "", html: `<span class="place-marker" data-place-marker>${placeSymbol[p.type]}</span>`, iconSize: [32, 32], iconAnchor: [16, 16] });
      const link = withBase(`${href(locale, "place")}?id=${encodeURIComponent(p.id)}`);
      // The list holds the same links in tab order, so markers stay out of it.
      c.L.marker([p.lat, p.lon], { icon, title: name, keyboard: false })
        .bindPopup(`<strong>${escape(name)}</strong><br>${escape(t.places.type[p.type])}<br><a href="${escape(link)}">${escape(m.open)}</a>`)
        .addTo(c.layer);
    }
    if (places.length) c.map.fitBounds(c.L.latLngBounds(places.map((p) => [p.lat, p.lon])), { padding: [30, 30], maxZoom: 13 });
  }, [places, state, locale, t, m.open]);

  if (state === "failed") return <p className="rounded-xl bg-white p-4 text-slate-700 shadow-sm">{m.failed}</p>;
  return (
    <div>
      {/* "isolate" keeps Leaflet's own layers beneath the page's menus. */}
      <div ref={box} role="region" aria-label={m.label} className="isolate h-[60vh] min-h-80 w-full overflow-hidden rounded-md bg-sea-100 shadow-sm" data-places-map />
      <p className="mt-2 text-sm text-slate-600">{state === "loading" ? m.loading : m.hint}</p>
    </div>
  );
}
