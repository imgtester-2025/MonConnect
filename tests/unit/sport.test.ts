import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getDictionary } from "../../src/lib/i18n";
import { finderPath } from "../../src/lib/home";
import { placeTheme } from "../../src/lib/illustrations";
import { eatTypes, placeSymbol, sportFilters, sportTypes, visitFilters, visitTypes } from "../../src/lib/places";
import * as shared from "../../supabase/functions/_shared/places";
import { familyRows, playgroundNames, playgroundsWanted } from "../../supabase/functions/_shared/children";
import { listedRows } from "../../supabase/functions/_shared/sport";

const el = (id: number, tags: Record<string, string>, lat = 53.3, lon = -4.4) => ({ type: "way" as const, id, center: { lat, lon }, tags });
const typeOf = (tags: Record<string, string>) => shared.fromOsm(el(1, { name: "X", ...tags }))?.type;

describe("sport and leisure", () => {
  it("has the same types in the website, the importer and the database", () => {
    expect([...sportTypes].sort()).toEqual([...shared.sportTypes].sort());
    const added = ["20261223000600_sport_types", "20261223000800_children_types"].flatMap((file) =>
      [...readFileSync(new URL(`../../supabase/migrations/${file}.sql`, import.meta.url), "utf8").matchAll(/place_type add value if not exists '([a-z_]+)'/g)].map((m) => m[1]));
    expect(added.sort()).toEqual([...sportTypes, "play_centre", "playground"].sort());
  });
  it("names every type and filter in both languages, with a map symbol", () => {
    for (const locale of ["en", "cy"] as const) {
      const p = getDictionary(locale).places;
      for (const k of [...eatTypes, ...visitTypes, ...sportTypes]) expect(p.types[k] && p.type[k] && placeSymbol[k], k).toBeTruthy();
      for (const k of [...sportFilters, ...visitFilters]) expect(p.filters[k] && p.facilityYes[k], k).toBeTruthy();
    }
  });
  it("shows a photo of the sport, or the community where there is none", () => {
    for (const type of sportTypes) expect(!!placeTheme({ kind: "sport", type, name: "X", cuisine: [] }), type).toBe(!["hall", "riding", "skate_park", "sports_club"].includes(type));
  });
  it("tells venues apart by what they're for", () => {
    expect(typeOf({ leisure: "pitch", sport: "bowls" })).toBe("bowls");
    expect(typeOf({ leisure: "pitch", sport: "soccer;football" })).toBe("football");
    expect(typeOf({ leisure: "sports_centre", sport: "swimming,tennis,football" })).toBe("leisure_centre");
    expect(typeOf({ leisure: "sports_centre", sport: "climbing" })).toBe("climbing");
    expect(typeOf({ leisure: "golf_course" })).toBe("golf");
    expect(typeOf({ amenity: "community_centre" })).toBe("hall");
    expect(typeOf({ amenity: "pub", sport: "bowls" })).toBe("pub");
  });
  it("leaves out private, unnamed and unidentified pitches", () => {
    expect(shared.fromOsm(el(1, { leisure: "pitch", sport: "tennis" }))).toBeNull();
    expect(typeOf({ leisure: "pitch", sport: "tennis", access: "private" })).toBeUndefined();
    expect(typeOf({ leisure: "pitch" })).toBeUndefined();
    // The gymnasium inside RAF Valley.
    expect(shared.fromOsm(el(270248412, { leisure: "sports_centre", name: "The Prince of Wales Gymnasium" }))).toBeNull();
  });
  it("names the bowling greens the map leaves unnamed, and asks for them", () => {
    const row = shared.fromOsm(el(367319084, { leisure: "pitch", sport: "bowls" }));
    expect(row).toMatchObject({ kind: "sport", type: "bowls", name: "Trearddur Bay Bowling Green", name_cy: "Lawnt Fowlio Bae Trearddur" });
    expect(shared.overpassPlacesQuery()).toContain("way(367319084);");
  });
  it("uses the English and Welsh names where the map has both", () => {
    const row = shared.fromOsm(el(1, { leisure: "sports_centre", name: "Trac Môn", "name:en": "Anglesey Circuit", sport: "motor" }));
    expect(row).toMatchObject({ name: "Anglesey Circuit", name_cy: "Trac Môn", type: "motorsport" });
  });
  it("lists a club once when its pitches are drawn separately, and keeps clubs elsewhere", () => {
    const pitch = { leisure: "pitch", sport: "soccer", name: "Holyhead Hotspurs" };
    const rows = shared.osmPlaces([el(1, pitch), el(2, { ...pitch, website: "https://example.org" }, 53.3009), el(3, pitch, 53.4), el(4, { amenity: "pub", name: "Holyhead Hotspurs" })]);
    expect(rows.map((r) => r.source_ref)).toEqual(["way/2", "way/3", "way/4"]);
  });
  it("gives every venue on the checked list a page it was checked against, and a place on the island", () => {
    const rows = [...listedRows(), ...familyRows()];
    expect(new Set(rows.map((r) => r.source_ref)).size).toBe(rows.length);
    for (const r of rows) {
      expect(r.kind, r.name).toBe(shared.kindOf(r.type));
      expect(r.source_url, r.name).toMatch(/^https:\/\//);
      expect(r.name_cy || r.name === "Dragon Karate Cymru", r.name).toBeTruthy();
      expect(!!r.details?.description, r.name).toBe(!!r.details?.description_cy);
      if (r.postcode) expect(shared.cleanPostcode(r.postcode)).toBe(r.postcode);
      expect(r.lat > 53.12 && r.lat < 53.44 && r.lon > -4.72 && r.lon < -4.03, r.name).toBe(true);
    }
  });
  it("lists playgrounds only from the checked set, with a name in both languages", () => {
    expect(shared.fromOsm(el(367319085, { leisure: "playground" }))).toMatchObject({
      kind: "visit", type: "playground", name: "Playground, Lôn Isallt, Trearddur Bay", name_cy: "Cae chwarae, Lôn Isallt, Bae Trearddur", facilities: { children: true },
    });
    expect(shared.fromOsm(el(1, { leisure: "playground", name: "Holiday park playground" }))).toBeNull();
    const names = playgroundsWanted.map((ref) => playgroundNames(ref)?.name);
    expect(new Set(names).size).toBe(names.length);
    for (const ref of playgroundsWanted) expect(shared.overpassPlacesQuery()).toContain(`${ref.replace("/", "(")});`);
  });
  it("marks clubs that take children", () => {
    expect(shared.fromOsm(el(132067395, { leisure: "pitch", sport: "cricket", name: "Menai Bridge Cricket Club" }))?.facilities).toEqual({ juniors: true });
  });
  it("is one of the finder's answers", () => {
    expect(finderPath("/en/", { kind: "sport", what: "bowls", where: "", free: true })).toBe("/en/sport-leisure/?type=bowls");
  });
});
