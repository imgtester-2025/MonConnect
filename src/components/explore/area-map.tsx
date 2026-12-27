"use client";

import { useMemo } from "react";
import { areaBox, areaPath, exploreAreas, MAP_HEIGHT, MAP_WIDTH, spaceOut, toMap, wholeMap, type ExploreArea } from "@/lib/explore";
import type { Dictionary } from "@/lib/i18n";

const fills: Record<ExploreArea, string> = {
  "holy-island": "var(--color-coral-500)",
  "north-coast": "var(--color-sun-400)",
  "east-coast": "var(--color-mint-300)",
  "menai-strait": "var(--color-sea-700)",
  "south-west": "var(--color-sun-300)",
  heart: "var(--color-teal-600)",
};

/** Where each area's name sits, in latitude and longitude. */
const names: Record<ExploreArea, [number, number]> = {
  "holy-island": [53.283, -4.618],
  "north-coast": [53.385, -4.43],
  "east-coast": [53.332, -4.255],
  "menai-strait": [53.243, -4.165],
  "south-west": [53.202, -4.41],
  heart: [53.288, -4.385],
};

const paths = exploreAreas.map((area) => ({ area, d: areaPath(area) }));
const percent = (value: number, of: number) => `${(value / of) * 100}%`;

/** The coloured shapes. Decoration only: every area is also a button or link beside the map. */
export function AreaShapes({ chosen = null, lit = null, onChoose, onLight }: {
  chosen?: ExploreArea | null; lit?: ExploreArea | null; onChoose?: (a: ExploreArea) => void; onLight?: (a: ExploreArea | null) => void;
}) {
  const box = chosen ? areaBox(chosen) : wholeMap;
  const scale = MAP_WIDTH / box.width;
  return (
    <svg aria-hidden="true" viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`} className="absolute inset-0 h-full w-full">
      <g className="transition-transform duration-500 motion-reduce:transition-none" style={{ transform: `scale(${scale}) translate(${-box.x}px, ${-box.y}px)` }}>
        {paths.map(({ area, d }) => (
          <path key={area} d={d} data-area-shape={area} fill={fills[area]} stroke="white" strokeWidth={lit === area ? 5 : 2} vectorEffect="non-scaling-stroke" strokeLinejoin="round"
            className={`transition-opacity ${onChoose && chosen !== area ? "cursor-pointer" : ""}`}
            opacity={chosen ? (chosen === area ? 1 : 0.3) : lit && lit !== area ? 0.6 : 1}
            onClick={() => onChoose?.(area)} onPointerEnter={(e) => e.pointerType === "mouse" && onLight?.(area)} onPointerLeave={() => onLight?.(null)} />
        ))}
      </g>
    </svg>
  );
}

export function AreaNames({ t }: { t: Dictionary }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      {exploreAreas.map((area) => {
        const p = toMap(...names[area]);
        return (
          <span key={area} className="absolute w-max max-w-[5.5rem] -translate-x-1/2 -translate-y-1/2 rounded-lg bg-white/90 px-1.5 py-0.5 text-center text-xs font-bold leading-tight text-sea-900 shadow-sm sm:max-w-32 sm:px-2.5 sm:py-1 sm:text-base"
            style={{ left: percent(p.x, MAP_WIDTH), top: percent(p.y, MAP_HEIGHT) }}>
            {t.spots.areas[area]}
          </span>
        );
      })}
    </div>
  );
}

export interface MapSpot { slug: string; name: string; lat: number; lon: number }

/** One area close up, with a numbered marker for each place. The numbers match the cards. */
export function AreaSpots({ area, spots, active, onActive }: {
  area: ExploreArea; spots: MapSpot[]; active: string | null; onActive: (slug: string) => void;
}) {
  const box = areaBox(area);
  const pins = useMemo(() => {
    const view = areaBox(area);
    // Wide enough apart for a thumb on a small phone, and never off the edge of the map.
    const gap = view.width * 0.14;
    const edge = view.width * 0.075;
    const keep = (value: number, size: number) => Math.min(size - edge, Math.max(edge, value));
    const at = spots.map((s) => {
      const p = toMap(s.lat, s.lon);
      return { slug: s.slug, name: s.name, x: p.x - view.x, y: p.y - view.y, trueX: p.x - view.x, trueY: p.y - view.y };
    });
    return spaceOut(at.map((p) => ({ ...p, x: keep(p.x, view.width), y: keep(p.y, view.height) })), gap)
      .map((p) => ({ ...p, x: keep(p.x, view.width), y: keep(p.y, view.height) }));
  }, [area, spots]);

  return (
    <>
      {/* A line back to the true spot, where markers had to be moved apart. */}
      <svg aria-hidden="true" viewBox={`0 0 ${box.width} ${box.height}`} className="pointer-events-none absolute inset-0 h-full w-full">
        {pins.map((p) => (
          <g key={p.slug} stroke="var(--color-sea-950)" strokeWidth={2} fill="var(--color-sea-950)">
            <line x1={p.x} y1={p.y} x2={p.trueX} y2={p.trueY} vectorEffect="non-scaling-stroke" />
            <circle cx={p.trueX} cy={p.trueY} r={box.width * 0.008} stroke="none" />
          </g>
        ))}
      </svg>
      {pins.map((p, i) => (
        <button key={p.slug} type="button" aria-label={`${i + 1}. ${p.name}`} aria-pressed={active === p.slug} title={p.name} data-pin={p.slug}
          onClick={() => onActive(p.slug)} onPointerEnter={(e) => e.pointerType === "mouse" && onActive(p.slug)} onFocus={() => onActive(p.slug)}
          className={`absolute flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 text-lg font-bold shadow-md ${active === p.slug ? "z-10 scale-110 border-sea-950 bg-sun-400 text-sea-950" : "border-white bg-sea-900 text-white"}`}
          style={{ left: percent(p.x, box.width), top: percent(p.y, box.height) }}>
          {i + 1}
        </button>
      ))}
    </>
  );
}
