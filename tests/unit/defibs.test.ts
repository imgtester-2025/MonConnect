import { describe, expect, it } from "vitest";
import { directionTo, followNearest, googleMapsUrl, navigateUrl, parseSaved } from "@/lib/defibs";

const at = { lat: 53.3, lon: -4.6 };
const iphone = (os: string) => `Mozilla/5.0 (iPhone; CPU iPhone OS ${os} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1`;

describe("defibrillator map", () => {
  it("names the compass direction, allowing for longitude narrowing this far north", () => {
    const go = (dLat: number, dLon: number) => directionTo(at, { lat: at.lat + dLat, lon: at.lon + dLon });
    expect([go(0.01, 0), go(0, 0.01), go(-0.01, 0), go(0, -0.01), go(0.0001, -0.00001)]).toEqual(["n", "e", "s", "w", "n"]);
    expect(go(0.006, 0.01)).toBe("ne");
    expect(go(-0.006, -0.01)).toBe("sw");
  });

  it("points at the nearest without flipping between two at similar distances", () => {
    const rows = [{ id: "a", metres: 200 }, { id: "b", metres: 230 }];
    expect(followNearest(null, rows, 10)).toBe("a");
    expect(followNearest("b", rows, 10)).toBe("b");
    expect(followNearest("b", [{ id: "a", metres: 100 }, { id: "b", metres: 230 }], 10)).toBe("a");
    // A rough position isn't good enough to change course on.
    expect(followNearest("b", [{ id: "a", metres: 100 }, { id: "b", metres: 230 }], 400)).toBe("b");
    expect(followNearest("gone", rows, 10)).toBe("a");
    expect(followNearest("a", [{ id: "a", metres: null }], 10)).toBeNull();
    expect(followNearest("a", [], 10)).toBeNull();
  });

  it("hands over to Apple Maps on iPhones, in the form that version knows, and Google Maps elsewhere", () => {
    expect(navigateUrl(at, "walking", iphone("18_3"))).toBe("https://maps.apple.com/?daddr=53.300000,-4.600000&dirflg=w");
    expect(navigateUrl(at, "driving", iphone("17_6_1"))).toContain("dirflg=d");
    for (const os of ["18_4", "18_6", "26_1"]) {
      expect(navigateUrl(at, "walking", iphone(os)), os).toBe("https://maps.apple.com/directions?destination=53.300000,-4.600000&mode=walking");
    }
    const ipad = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15";
    expect(navigateUrl(at, "walking", ipad, 5)).toContain("maps.apple.com/directions");
    expect(navigateUrl(at, "walking", ipad)).toBe(googleMapsUrl(at, "walking"));
    expect(googleMapsUrl(at, "walking")).toBe("https://www.google.com/maps/dir/?api=1&destination=53.300000%2C-4.600000&travelmode=walking&dir_action=navigate");
  });

  it("only trusts a saved list that is whole", () => {
    const place = { id: "1", kind: "defibrillator", name: "Defibrillator", details: {}, ...at };
    const saved = { savedAt: "2026-12-24T10:00:00.000Z", places: [place], towns: [], tiles: null };
    expect(parseSaved(JSON.stringify(saved))?.places).toHaveLength(1);
    for (const bad of [null, "", "{", "[]", JSON.stringify({ ...saved, places: [] }), JSON.stringify({ ...saved, savedAt: "x" }), JSON.stringify({ ...saved, places: [{ ...place, lat: "53" }] })]) {
      expect(parseSaved(bad)).toBeNull();
    }
  });
});
