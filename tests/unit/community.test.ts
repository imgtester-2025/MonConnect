import { describe, expect, it } from "vitest";
import {
  boundaryPolygon, datamapWfsUrl, dedupeBusRoutes, fromGp, fromOsmBusRoute, fromOsmService, fromPolice, overpassServicesQuery,
} from "../../supabase/functions/_shared/community";
import { formatKm, isStale, matchCommunities, osmMapLink, placeIndex, placesIn } from "@/lib/community";

describe("community data import mapping", () => {
  it("maps DataMapWales GP sites for Anglesey only", () => {
    const main = fromGp({ properties: { wcode: "W94043", practicename: "Gwalchmai Surgery", latitude: 53.25, longitude: -4.41, lacode: "W06000001" } }, false);
    expect(main).toMatchObject({ kind: "gp_surgery", source_ref: "gp/W94043", details: { branch: false } });
    const branch = fromGp({ properties: { wcode: "W94043a", practicename: "Bryngwran Surgery", mainpracticename: "Gwalchmai Surgery", latitude: 53.27, longitude: -4.48, lacode: "W06000001" } }, true);
    expect(branch?.details).toEqual({ practice_code: "W94043a", branch: true, main_practice: "Gwalchmai Surgery" });
    expect(fromGp({ properties: { wcode: "W00005", practicename: "Aber", latitude: 51.6, longitude: -3.2, lacode: "W06000018" } }, false)).toBeNull();
    expect(datamapWfsUrl("gpmainsites_ogl")).toContain("CQL_FILTER=lacode%3D%27W06000001%27");
  });

  it("maps police.uk neighbourhoods with a closed boundary and officer names only", () => {
    const poly = boundaryPolygon([{ latitude: "53.1", longitude: "-4.1" }, { latitude: "53.2", longitude: "-4.1" }, { latitude: "53.2", longitude: "-4.2" }]);
    expect(poly).toEqual({ type: "Polygon", coordinates: [[[-4.1, 53.1], [-4.1, 53.2], [-4.2, 53.2], [-4.1, 53.1]]] });
    expect(boundaryPolygon([{ latitude: "1", longitude: "1" }])).toBeNull();
    const row = fromPolice({ id: "YMW25", name: "Rhosneigr", url_force: "https://www.police.uk/x/", centre: { latitude: "53.23", longitude: "-4.5" } }, poly,
      [{ name: "A Officer", rank: "Police Constable", bio: "<p>secret</p>" } as never]);
    expect(row).toMatchObject({ kind: "police_team", source_ref: "north-wales/YMW25", lat: 53.23, source_url: "https://www.police.uk/x/" });
    expect(row?.details).toEqual({ neighbourhood_id: "YMW25", officers: [{ name: "A Officer", rank: "Police Constable" }] });
    expect(fromPolice({ id: "GNW01", name: "Bangor" }, null, [])).toBeNull();
  });

  it("maps OpenStreetMap services and skips private or unnamed ones", () => {
    const row = fromOsmService({ type: "node", id: 7, lat: 53.3, lon: -4.6, tags: { amenity: "pharmacy", name: "Fferyllfa", "name:cy": "Fferyllfa", "addr:postcode": "ll651aa", website: "example.com", opening_hours: "Mo-Fr 09:00-17:30" } });
    expect(row).toMatchObject({ kind: "pharmacy", postcode: "LL65 1AA", website: "https://example.com", details: { opening_hours: "Mo-Fr 09:00-17:30" } });
    expect(fromOsmService({ type: "node", id: 8, lat: 1, lon: 1, tags: { amenity: "pharmacy", name: "Staff only", access: "private" } })).toBeNull();
    expect(fromOsmService({ type: "node", id: 9, lat: 1, lon: 1, tags: { amenity: "bench" } })).toBeNull();
    expect(overpassServicesQuery()).toContain('area["ISO3166-2"="GB-AGY"]');
  });

  it("builds bus routes as lines and keeps one row per route and direction pair", () => {
    const way = (n: number) => ({ type: "way", role: "", geometry: Array.from({ length: n }, (_, i) => ({ lat: 53 + i / 100, lon: -4.5 })) });
    const a = fromOsmBusRoute({ type: "relation", id: 1, tags: { route: "bus", ref: "4", name: "4: Holyhead => Bangor", from: "Holyhead", to: "Bangor", operator: "Arriva" }, members: [way(3)] })!;
    const b = fromOsmBusRoute({ type: "relation", id: 2, tags: { route: "bus", ref: "4", name: "4: Bangor => Holyhead", from: "Bangor", to: "Holyhead" }, members: [way(5)] })!;
    const c = fromOsmBusRoute({ type: "relation", id: 3, tags: { route: "bus", ref: "62", name: "62" }, members: [way(2), { type: "node", role: "stop" }] })!;
    expect(a.area?.type).toBe("MultiLineString");
    expect(fromOsmBusRoute({ type: "relation", id: 4, tags: { route: "bus", ref: "9" }, members: [] })).toBeNull();
    expect(dedupeBusRoutes([a, b, c]).map((r) => r.source_ref)).toEqual(["relation/2", "relation/3"]);
  });
});

describe("community page helpers", () => {
  const list = [
    { slug: "llanfaelog", name_en: "Llanfaelog", name_cy: "Llanfaelog", wards: [] },
    { slug: "holyhead", name_en: "Holyhead", name_cy: "Caergybi", wards: [] },
  ];
  const places = {
    llanfaelog: [
      { name_en: "Rhosneigr", name_cy: "Rhosneigr", aliases: [] },
      { name_en: "Llanfaelog", name_cy: "Llanfaelog", aliases: [] },
      { name_en: "Bryn Du", name_cy: "Bryn-du", aliases: [] },
    ],
  };
  it("lists the villages in a community and marks the one searched for", () => {
    expect(placesIn(list[0], places.llanfaelog, "bryndu", "cy")).toEqual([{ name: "Bryn-du", found: true }, { name: "Rhosneigr", found: false }]);
    expect(placeIndex(list, places, "en").map((p) => [p.name, p.community])).toEqual([["Bryn Du", "Llanfaelog"], ["Llanfaelog", null], ["Rhosneigr", "Llanfaelog"]]);
  });
  it("finds a community by Welsh name or by a village inside it", () => {
    expect(matchCommunities(list, "caergybi").map((c) => c.slug)).toEqual(["holyhead"]);
    expect(matchCommunities(list, "Rhosneigr", places).map((c) => c.slug)).toEqual(["llanfaelog"]);
    expect(matchCommunities(list, "  ")).toHaveLength(2);
  });
  it("formats distances, staleness and map links", () => {
    expect(formatKm(885, "en")).toBe("0.9");
    expect(formatKm(14_600, "en")).toBe("15");
    expect(isStale("2026-01-01T00:00:00Z", 120, new Date("2026-12-20"))).toBe(true);
    expect(isStale("2026-12-01T00:00:00Z", 120, new Date("2026-12-20"))).toBe(false);
    expect(isStale(null, 120)).toBe(true);
    expect(osmMapLink(53.2, -4.5)).toBe("https://www.openstreetmap.org/?mlat=53.20000&mlon=-4.50000#map=16/53.20000/-4.50000");
  });
});
