"use client";

import "leaflet/dist/leaflet.css";
import type { DivIcon, LayerGroup, Map as LeafletMap, Marker } from "leaflet";
import { useEffect, useRef, useState } from "react";
import type { Position } from "@/components/live-map/hooks";
import { escapeHtml } from "@/components/travel/live-buses";
import { spreadPins, type Tiles } from "@/lib/live-map";
import type { Spot } from "@/lib/local-help";

/** The island's middle and a zoom that fits it on a phone. */
const centre: [number, number] = [53.28, -4.38];
/** With more markers than this, they shrink to dots until the reader zooms in, and the list is the way through them by keyboard. */
const MANY = 60;
const DOTS_BELOW_ZOOM = 13;

export interface Pin extends Spot {
  id: string;
  title: string;
  /** What the marker holds. Trusted markup: never anything typed by a member or read from a feed. */
  marker: string;
  markerClass?: string;
}
interface Props {
  pins: Pin[];
  targetId: string | null;
  position: Position | null;
  /** Where distances are measured from when the reader chose a town. */
  from: Spot | null;
  tiles: Tiles | null;
  /** Changes when the reader asks to be shown something, which brings the map back to it. */
  view: number;
  text: { label: string; you: string; centre: string; pictures: string; failed: string };
  onPick: (id: string) => void;
  onReady: () => void;
}

/** Places, the reader's own moving position and a dashed line between it and the place they're heading for. */
export function LiveMap({ pins, targetId, position, from, tiles, view, text, onPick, onReady }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<{ map: LeafletMap; pins: LayerGroup; me: LayerGroup; L: typeof import("leaflet") } | null>(null);
  const markers = useRef(new Map<string, { marker: Marker; icon: (on: boolean) => DivIcon }>());
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [noPictures, setNoPictures] = useState(false);
  const [following, setFollowing] = useState(true);
  const [dots, setDots] = useState(true);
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
      m.on("zoomend", () => setDots(m.getZoom() < DOTS_BELOW_ZOOM));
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
    markers.current.clear();
    const offsets = spreadPins(pins);
    pins.forEach((p, i) => {
      const [x, y] = offsets[i];
      const icon = (on: boolean) => m.L.divIcon({
        className: "",
        html: `<span class="map-pin ${p.markerClass ?? "place-marker"}${on ? " map-target" : ""}" data-pin="${escapeHtml(p.id)}">${p.marker}</span>`,
        iconSize: [44, 44],
        iconAnchor: [22 - x, 22 - y],
      });
      const marker = m.L.marker([p.lat, p.lon], { icon: icon(false), title: p.title, alt: p.title, keyboard: pins.length <= MANY })
        .on("click", () => callbacks.current.onPick(p.id)).addTo(m.pins);
      markers.current.set(p.id, { marker, icon });
    });
  }, [ready, pins]);

  // Only the marker that changes is redrawn, so following stays quick with hundreds of them.
  useEffect(() => {
    const at = targetId ? markers.current.get(targetId) : undefined;
    if (!ready || !at) return;
    at.marker.setIcon(at.icon(true)).setZIndexOffset(1000);
    return () => { at.marker.setIcon(at.icon(false)).setZIndexOffset(0); };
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
      }).bindTooltip(escapeHtml(text.you), { permanent: true, direction: target && target.lat > position.lat ? "bottom" : "top", offset: [0, target && target.lat > position.lat ? 12 : -12], className: "me-label" }).addTo(m.me);
    }
  }, [ready, start, target, position, text.you]);

  const located = position !== null;
  useEffect(() => setFollowing(true), [view, located]);

  // Keep the reader and the place they're heading for in view; before either is known, show every place.
  useEffect(() => {
    const m = map.current;
    const spots = start || target ? [start, target] : pins;
    if (!ready || !m || !following || !spots.length) return;
    moving.current = true;
    m.map.fitBounds(m.L.latLngBounds(spots.flatMap((s): [number, number][] => (s ? [[s.lat, s.lon]] : []))),
      { padding: [44, 60], maxZoom: start || target ? 17 : 13, animate: false });
    moving.current = false;
  }, [ready, following, start, target, pins]);

  if (failed) return <p role="alert" className="rounded-xl bg-white p-4 text-slate-800">{text.failed}</p>;
  return (
    <div>
      {/* "isolate" keeps Leaflet's own layers beneath the page's menus. */}
      <div className={`relative isolate ${dots && pins.length > MANY ? "map-dots" : ""}`}>
        <div ref={box} role="region" aria-label={text.label} className="h-[46svh] min-h-72 w-full overflow-hidden rounded-xl bg-slate-200 ring-1 ring-slate-300 lg:h-[32rem]" data-live-map />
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
