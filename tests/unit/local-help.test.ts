import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fromOsmDefibrillator, overpassServicesQuery } from "../../supabase/functions/_shared/community";
import { currentNotice, directionsUrl, helpPlaces, inLanguage, metresBetween, nearestWithin, sortPlaces, telLink, type HelpPlace } from "@/lib/local-help";

const place = (name: string, lat: number, lon: number): HelpPlace => ({
  id: name, kind: "defibrillator", name, name_cy: null, address: null, postcode: null, telephone: null, website: null,
  details: {}, source: "openstreetmap", source_url: null, checked_at: "2026-12-23", lat, lon,
});

describe("defibrillator import", () => {
  const el = (tags: Record<string, string>) => fromOsmDefibrillator({ type: "node", id: 5, lat: 53.3, lon: -4.6, tags: { emergency: "defibrillator", ...tags } });
  it("asks for defibrillators and never keeps a cabinet code", () => {
    expect(overpassServicesQuery()).toContain('"emergency"="defibrillator"');
    const row = el({ "defibrillator:code": "C1234X", "defibrillator:location": "Outside the hall", indoor: "no", opening_hours: "24/7" });
    expect(row).toMatchObject({ kind: "defibrillator", source_ref: "node/5", details: { location_en: "Outside the hall", opening_hours: "24/7" } });
    expect(JSON.stringify(row)).not.toContain("C1234X");
    const seeded = readFileSync("supabase/migrations/20261223002300_local_help_places.sql", "utf8");
    expect(seeded).not.toMatch(/cabinet code|:code|"code/i);
  });
  it("skips private ones and says indoors only when the device is inside a building", () => {
    expect(el({ access: "private" })).toBeNull();
    expect(el({ indoor: "yes", "defibrillator:location": "Reception" })?.details).toMatchObject({ indoor: true });
    expect(el({ indoor: "yes", "defibrillator:location": "On shop exterior wall" })?.details).not.toHaveProperty("indoor");
    expect(el({ indoor: "yes", booth: "K6" })?.details).toEqual({});
  });
});

describe("local help helpers", () => {
  it("sorts by distance from the reader, and by name without a position", () => {
    const rows = [place("Amlwch", 53.41, -4.345), place("Holyhead", 53.309, -4.633)];
    expect(sortPlaces(rows, { lat: 53.31, lon: -4.63 }).map((r) => r.name)).toEqual(["Holyhead", "Amlwch"]);
    expect(sortPlaces(rows, null).map((r) => [r.name, r.metres])).toEqual([["Amlwch", null], ["Holyhead", null]]);
    expect(metresBetween({ lat: 53.309, lon: -4.633 }, { lat: 53.41, lon: -4.345 })).toBeGreaterThan(21_000);
    expect(metresBetween({ lat: 53.309, lon: -4.633 }, { lat: 53.41, lon: -4.345 })).toBeLessThan(23_000);
    expect(nearestWithin({ lat: 53.31, lon: -4.63 }, rows, 5_000)?.name).toBe("Holyhead");
    expect(nearestWithin({ lat: 52, lon: -4.63 }, rows, 5_000)).toBeNull();
  });
  it("sends directions to the postal address of a hand-kept place and the exact point of a mapped one", () => {
    expect(directionsUrl({ source: "manual", address: "44 Market Street, Holyhead", postcode: "LL65 1UN", lat: 1, lon: 1 }))
      .toBe("https://www.google.com/maps/dir/?api=1&destination=44%20Market%20Street%2C%20Holyhead%2C%20LL65%201UN");
    expect(directionsUrl(place("x", 53.3, -4.6))).toContain("destination=53.300000%2C-4.600000");
  });
  it("drops a dated notice after its last day and keeps the language's own text", () => {
    const n = { notice_en: "Closed", notice_cy: "Ar gau", notice_until: "2027-01-04" };
    expect(currentNotice(n, "cy", new Date("2027-01-04T12:00:00Z"))).toBe("Ar gau");
    expect(currentNotice(n, "en", new Date("2027-01-05T00:30:00Z"))).toBeNull();
    expect(inLanguage({ hours_en: "9 to 5", hours_cy: null }, "hours", "cy")).toBe("9 to 5");
    expect(telLink("116 123")).toBe("tel:116123");
    expect(helpPlaces([{ ...place("a", 0, 0), point: null }])).toEqual([]);
  });
});
