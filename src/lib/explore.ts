import areaShapes from "./explore-areas.json";
import type { PlaceType } from "@/lib/places";

/** The parts of the island on the Explore Anglesey map. Each is a group of community council areas. */
export const exploreAreas = ["holy-island", "north-coast", "east-coast", "menai-strait", "south-west", "heart"] as const;
export type ExploreArea = (typeof exploreAreas)[number];

/** Null for `en` and `cy` means there is no amount to show, or it hasn't been checked recently enough. */
export interface Cost {
  kind: "open" | "free" | "paid" | "none";
  en: string | null;
  cy: string | null;
  url: string | null;
  checked: string;
}

/** What `explore_spots_list()` returns. */
export interface ExploreSpot {
  slug: string;
  area: ExploreArea;
  kind: "attraction" | "gem";
  type: PlaceType;
  name_en: string;
  name_cy: string;
  why_en: string;
  why_cy: string;
  lat: number;
  lon: number;
  destination: string | null;
  entry: Cost | null;
  parking: Cost | null;
  toilets: "yes" | "seasonal" | "no" | null;
  dogs: "yes" | "leads" | "seasonal" | "no" | null;
  note_en: string | null;
  note_cy: string | null;
  source_name: string;
  source_url: string;
  place_id: string | null;
}

export type ExploreShow = "all" | "gems" | "free";
export const matchesShow = (s: Pick<ExploreSpot, "kind" | "entry">, show: ExploreShow) =>
  show === "all" || (show === "gems" ? s.kind === "gem" : s.entry?.kind === "free" || s.entry?.kind === "open");

// The drawing: longitude and latitude flattened onto a sheet 1000 wide.
const WEST = -4.71;
const NORTH = 53.445;
const SQUASH = Math.cos((53.28 * Math.PI) / 180);
export const MAP_WIDTH = 1000;
const SCALE = MAP_WIDTH / ((-4.005 - WEST) * SQUASH);
export const MAP_HEIGHT = Math.round((NORTH - 53.115) * SCALE);

/** The frame every drawing of the map sits in. */
export const mapFrame = "relative isolate w-full overflow-hidden rounded-2xl bg-sea-100";
export const mapShape = { aspectRatio: `${MAP_WIDTH} / ${MAP_HEIGHT}` };

type Ring = [number, number][];
const shapes = areaShapes as unknown as Record<ExploreArea, Ring[]>;

export const toMap = (lat: number, lon: number) => ({ x: (lon - WEST) * SQUASH * SCALE, y: (NORTH - lat) * SCALE });

export function areaPath(area: ExploreArea): string {
  return shapes[area].map((ring) => `M${ring.map(([lon, lat]) => {
    const p = toMap(lat, lon);
    return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
  }).join("L")}Z`).join("");
}

export interface Box { x: number; y: number; width: number; height: number }
export const wholeMap: Box = { x: 0, y: 0, width: MAP_WIDTH, height: MAP_HEIGHT };

/** The part of the drawing to show for one area: all of it, with room around the edge, in the drawing's own proportions. */
export function areaBox(area: ExploreArea): Box {
  const points = shapes[area].flat().map(([lon, lat]) => toMap(lat, lon));
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const width = Math.max(right - left, ((bottom - top) * MAP_WIDTH) / MAP_HEIGHT) * 1.16;
  const height = (width * MAP_HEIGHT) / MAP_WIDTH;
  return { x: (left + right - width) / 2, y: (top + bottom - height) / 2, width, height };
}

/** Whether a position is inside an area's outline. */
export function inArea(area: ExploreArea, lat: number, lon: number): boolean {
  return shapes[area].some((ring) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  });
}

/** Moves markers apart until each can be tapped, keeping them as near their true spots as that allows. */
export function spaceOut<T extends { x: number; y: number }>(points: T[], gap: number): T[] {
  const out = points.map((p) => ({ ...p }));
  for (let round = 0; round < 60; round++) {
    let moved = false;
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const [a, b] = [out[i], out[j]];
        const far = Math.hypot(b.x - a.x, b.y - a.y);
        if (far >= gap - 0.01) continue;
        const angle = far > 0.01 ? Math.atan2(b.y - a.y, b.x - a.x) : i + j;
        const push = (gap - far) / 2;
        a.x -= Math.cos(angle) * push;
        a.y -= Math.sin(angle) * push;
        b.x += Math.cos(angle) * push;
        b.y += Math.sin(angle) * push;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return out;
}
