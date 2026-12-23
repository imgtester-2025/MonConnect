import { describe, expect, it } from "vitest";
import { parseForecast, refreshAt, weatherAgent, weatherPoint } from "../../supabase/functions/_shared/weather";
import { compass, defaultSpot, degrees, gpsSpot, hoursToShow, mph, parseSpot, placeSpot, pointFromHex, skyOf } from "@/lib/weather";

const start = Date.parse("2026-12-23T10:00:00Z");
const step = (i: number, data: object = {}) => ({
  time: new Date(start + i * 3600_000).toISOString().replace(".000", ""),
  data: {
    instant: { details: { air_temperature: 8.4 + i, wind_speed: 10, wind_from_direction: 225 } },
    next_1_hours: { summary: { symbol_code: "lightrain" }, details: { precipitation_amount: 0.3 } },
    next_6_hours: { summary: { symbol_code: "cloudy" }, details: { precipitation_amount: 2 } },
    ...data,
  },
});
const answer = (timeseries: object[]) => ({ type: "Feature", properties: { meta: { updated_at: "2026-12-23T09:31:00Z" }, timeseries } });
const valley = { slug: "valley", name_en: "Valley", name_cy: "Y Fali", lat: 53.283, lon: -4.563 };
const holyhead = { slug: "holyhead", name_en: "Holyhead", name_cy: "Caergybi", lat: 53.309, lon: -4.633 };

describe("weather function", () => {
  it("reads the hours, using the six-hour symbol but never its rain where hourly detail has ended", () => {
    const w = parseForecast(answer([step(0), step(1, { next_1_hours: undefined })]));
    expect(w.updated_at).toBe("2026-12-23T09:31:00Z");
    expect(w.hours[0]).toEqual({ time: "2026-12-23T10:00:00Z", temp: 8.4, wind: 10, wind_from: 225, symbol: "lightrain", rain: 0.3 });
    expect(w.hours[1]).toMatchObject({ symbol: "cloudy", rain: null });
  });
  it("refuses an answer without a forecast", () => {
    for (const bad of [null, {}, answer([]), answer([{ time: "x" }])]) expect(() => parseForecast(bad)).toThrow();
  });
  it("rounds the point and keeps to the British Isles", () => {
    expect(weatherPoint(53.283456, -4.563456)).toEqual({ lat: 53.28, lon: -4.56 });
    for (const [a, b] of [[40.7, -74], ["53", -4], [NaN, 0], [53, undefined]]) expect(weatherPoint(a, b)).toBeNull();
  });
  it("names the site to the service, or doesn't ask", () => {
    expect(weatherAgent("", "https://a.example,https://b.example")).toBe("MonConnect-weather/1.0 https://a.example");
    expect(weatherAgent("https://site.example", "https://a.example")).toContain("https://site.example");
    expect(weatherAgent("", "")).toBeNull();
  });
  it("asks again when the forecast expires, within limits", () => {
    expect(refreshAt("Wed, 23 Dec 2026 10:31:00 GMT", start)).toBe(start + 31 * 60_000);
    expect(refreshAt(null, start)).toBe(start + 10 * 60_000);
    expect(refreshAt("Thu, 24 Dec 2026 10:31:00 GMT", start)).toBe(start + 2 * 3600_000);
  });
});

describe("weather panel", () => {
  const w = parseForecast(answer(Array.from({ length: 12 }, (_, i) => step(i))));
  it("shows the hour the clock is in and three later ones", () => {
    const shown = hoursToShow(w, start + 2 * 3600_000 + 59 * 60_000)!;
    expect(shown.now.time).toBe("2026-12-23T12:00:00Z");
    expect(shown.later.map((h) => h.time.slice(11, 13))).toEqual(["15", "18", "21"]);
  });
  it("shows nothing once the forecast has run out or is missing", () => {
    expect(hoursToShow(w, start + 13 * 3600_000)).toBeNull();
    expect(hoursToShow({ status: "unavailable", updated_at: null, hours: [] }, start)).toBeNull();
    expect(hoursToShow(null, start)).toBeNull();
  });
  it("turns symbols into conditions", () => {
    expect(["clearsky_day", "clearsky_night", "fair_night", "lightrainshowers_day", "heavyrain", "rain", "lightssleetshowersandthunder_day", "snow", "new_thing", null].map(skyOf))
      .toEqual(["sunny", "clear", "mostlyClear", "showers", "heavyRain", "rain", "thunder", "snow", null, null]);
  });
  it("uses UK units", () => {
    expect(mph(10)).toBe(22);
    expect(degrees(-0.3)).toBe("0°");
    expect([0, 225, 350, 90].map(compass)).toEqual(["n", "sw", "n", "e"]);
  });
  it("names a GPS position after the nearest place, and keeps only a rounded one", () => {
    expect(gpsSpot(53.2891, -4.5712, [holyhead, valley])).toEqual({ kind: "gps", slug: "valley", name_en: "Valley", name_cy: "Y Fali", lat: 53.29, lon: -4.57 });
    expect(gpsSpot(51.5, -0.12, [holyhead, valley]).name_en).toBeNull();
  });
  it("reads a saved place back and ignores anything else", () => {
    const spots = [placeSpot(valley), gpsSpot(51.5, -0.12, []), defaultSpot];
    for (const s of spots) expect(parseSpot(JSON.stringify(s))).toEqual(s);
    for (const bad of [null, "", "{", "[]", '{"kind":"place","lat":53,"lon":-4}', '{"kind":"gps","lat":0,"lon":0}']) expect(parseSpot(bad)).toBeNull();
  });
  it("reads the database's point format", () => {
    const p = pointFromHex("0101000020E61000006ABC7493188410C077BE9F1A2F9D4A40")!;
    expect(p.lon).toBeCloseTo(-4.129, 6);
    expect(p.lat).toBeCloseTo(53.228, 6);
    expect(pointFromHex("junk")).toBeNull();
  });
});
