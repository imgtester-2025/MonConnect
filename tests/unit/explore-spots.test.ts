import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import data from "../../src/lib/content-photos.json";
import { areaBox, exploreAreas, inArea, matchesShow, spaceOut, toMap, type Cost, type ExploreArea } from "../../src/lib/explore";

const sql = readFileSync(new URL("../../supabase/migrations/20261227004000_explore_anglesey.sql", import.meta.url), "utf8");
const spots = [...sql.matchAll(/\('([a-z0-9-]+)', '([a-z-]+)', '(attraction|gem)', '(waiting|approved)',[^\n]*?(5[23]\.\d+), (-4\.\d+)/g)]
  .map(([, slug, area, kind, status, lat, lon]) => ({ slug, area: area as ExploreArea, kind, status, lat: Number(lat), lon: Number(lon) }));

describe("Explore Anglesey places", () => {
  it("puts places in every area, each inside the area it's listed under", () => {
    expect(spots.length).toBe(30);
    for (const area of exploreAreas) expect(spots.some((s) => s.area === area && s.status === "approved"), area).toBe(true);
    expect(spots.filter((s) => !inArea(s.area, s.lat, s.lon)).map((s) => s.slug)).toEqual([]);
  });
  it("never shows a hidden gem before it's approved", () => {
    expect(spots.filter((s) => s.kind === "gem" && s.status !== "waiting")).toEqual([]);
  });
  it("only has photos for places on the list", () => {
    const slugs = new Set(spots.map((s) => s.slug));
    expect(Object.keys(data.explore).filter((k) => !slugs.has(k))).toEqual([]);
  });
});

describe("the area map", () => {
  it("frames an area with everything in it on show", () => {
    for (const s of spots) {
      const box = areaBox(s.area);
      const p = toMap(s.lat, s.lon);
      expect(p.x > box.x && p.x < box.x + box.width && p.y > box.y && p.y < box.y + box.height, s.slug).toBe(true);
    }
  });
  it("moves close markers apart and leaves the rest alone", () => {
    const [a, b, c] = spaceOut([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 100, y: 0 }], 10);
    expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeGreaterThan(9.9);
    expect(c).toEqual({ x: 100, y: 0 });
    const [d, e] = spaceOut([{ x: 5, y: 5 }, { x: 5, y: 5 }], 10);
    expect(Math.hypot(e.x - d.x, e.y - d.y)).toBeGreaterThan(9.9);
  });
});

describe("the filters", () => {
  const cost = (kind: Cost["kind"]): Cost => ({ kind, en: null, cy: null, url: null, checked: "2026-12-27" });
  it("counts open access as free, but not an unknown price", () => {
    expect(matchesShow({ kind: "gem", entry: cost("open") }, "free")).toBe(true);
    expect(matchesShow({ kind: "gem", entry: null }, "free")).toBe(false);
    expect(matchesShow({ kind: "attraction", entry: cost("paid") }, "free")).toBe(false);
    expect(matchesShow({ kind: "attraction", entry: cost("free") }, "gems")).toBe(false);
    expect(matchesShow({ kind: "attraction", entry: null }, "all")).toBe(true);
  });
});
