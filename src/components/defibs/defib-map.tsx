"use client";

import "leaflet/dist/leaflet.css";
import type { LayerGroup, Map as LeafletMap } from "leaflet";
import { useEffect, useRef, useState } from "react";
import type { Position } from "@/components/defibs/hooks";
import { escapeHtml } from "@/components/travel/live-buses";
import type { Tiles } from "@/lib/defibs";
import type { Spot } from "@/lib/local-help";

/** The island's middle and a zoom that fits it on a phone. */
const centre: [number, number] = [53.28, -4.38];
const heart = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M12 21C5 15.4 2.5 12.3 2.5 8.6A5.1 5.1 0 0 1 12 6a5.1 5.1 0 0 1 9.5 2.6C21.5 12.3 19 15.4 12 21z"/><path fill="#166534" d="M13.2 7.2 8.6 13h2.900l-.9 4.500 4.800-6h-3z"/></svg>';

export interface Pin extends Spot {
  id: string;
  title: string;
}
interface Props {
  pins: Pin[];
  targetId: string | null;
  position: Position | null;
  /** Where distances are measured from when the reader chose a town. */
  from: Spot | null;
  tiles: Tiles | null;
  text: { label: string; you: string; centre: string; pictures: string; failed: string };
  onPick: (id: string) => void;
  onReady: () => void;
}

/** Defibrillators, the reader's own moving position and a dashed line between it and the one they're heading for. */
export function DefibMap({ pins, targetId, position, from, tiles, text, onPick, onReady }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<{ map: LeafletMap; pins: LayerGroup; me: LayerGroup; L: typeof import("leaflet") } | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [noPictures, setNoPictures] = useState(false);
  const [following, setFollowing] = useState(true);
  const moving = useRef(false);
  const callbacks = useRef({ onPick, onReady });
  useEffect(() => { callbacks.current = { onPick, onReady }; });

  useEffect(() => {
    let cancelled = false;
    void import("leaflet").then((L) => {
      if (cancelled || !box.current) return;
      const m = L.map(box.current, { center: centre, zoom: 9, scrollWheelZoom: false });
      // Once the reader moves the map themselves, it stays where they put it.
      m.on("dragstart zoomstart", () => { if (!moving.current) setFollowing(false); });
      map.current = { map: m, pins: L.layerGroup().addTo(m), me: L.layerGroup().addTo(m), L };
      setReady(true);
      callbacks.current.onReady();
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => {
      cancelled = true;
      map.current?.map.remove();
      map.current = null;
    };
  }, []);

  const { url, attribution } = tiles ?? { url: "", attribution: "" };
  useEffect(() => {
    if (!ready || !map.current || !url) return;
    const layer = map.current.L.tileLayer(url, { attribution: escapeHtml(attribution), maxZoom: 18 });
    layer.on("tileerror", () => setNoPictures(true)).on("tileload", () => setNoPictures(false)).addTo(map.current.map);
    return () => { layer.remove(); };
  }, [ready, url, attribution]);

  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    m.pins.clearLayers();
    for (const p of pins) {
      const on = p.id === targetId;
      const icon = m.L.divIcon({
        className: "",
        html: `<span class="defib-marker${on ? " defib-target" : ""}" data-defib="${escapeHtml(p.id)}">${heart}</span>`,
        iconSize: [44, 44],
        iconAnchor: [22, 22],
      });
      m.L.marker([p.lat, p.lon], { icon, title: p.title, alt: p.title, keyboard: true, zIndexOffset: on ? 1000 : 0 })
        .on("click", () => callbacks.current.onPick(p.id)).addTo(m.pins);
    }
  }, [ready, pins, targetId]);

  const target = pins.find((p) => p.id === targetId) ?? null;
  const start = position ?? from;
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    m.me.clearLayers();
    if (start && target) {
      m.L.polyline([[start.lat, start.lon], [target.lat, target.lon]], { color: "#0b3954", weight: 4, dashArray: "2 10", interactive: false }).addTo(m.me);
    }
    if (position) {
      m.L.circle([position.lat, position.lon], { radius: position.accuracy, color: "#1d4ed8", weight: 1, fillOpacity: 0.12, interactive: false }).addTo(m.me);
      m.L.marker([position.lat, position.lon], {
        icon: m.L.divIcon({ className: "", html: '<span class="me-marker" data-me></span>', iconSize: [22, 22], iconAnchor: [11, 11] }),
        title: text.you, alt: text.you, interactive: false, keyboard: false, zIndexOffset: 2000,
      }).addTo(m.me);
    }
  }, [ready, start, target, position, text.you]);

  // Keep the reader and the one they're heading for in view.
  useEffect(() => {
    const m = map.current;
    if (!ready || !m || !following || (!start && !target)) return;
    moving.current = true;
    const spots = [start, target].flatMap((s): [number, number][] => (s ? [[s.lat, s.lon]] : []));
    m.map.fitBounds(m.L.latLngBounds(spots), { padding: [44, 44], maxZoom: 17, animate: false });
    moving.current = false;
  }, [ready, following, start, target]);

  if (failed) return <p role="alert" className="rounded-xl bg-white p-4 text-slate-800">{text.failed}</p>;
  return (
    <div>
      <div className="relative isolate">
        <div ref={box} role="region" aria-label={text.label} className="h-[46svh] min-h-72 w-full overflow-hidden rounded-xl bg-slate-200 ring-1 ring-slate-300 lg:h-[32rem]" data-defib-map />
        {position && !following && (
          <button type="button" onClick={() => setFollowing(true)} className="absolute bottom-7 left-3 z-[1000] min-h-11 rounded-full bg-white px-4 font-bold text-sea-900 shadow-md ring-1 ring-slate-300">
            {text.centre}
          </button>
        )}
      </div>
      {ready && noPictures && <p role="status" className="mt-2 text-sm font-semibold text-slate-800">{text.pictures}</p>}
    </div>
  );
}
