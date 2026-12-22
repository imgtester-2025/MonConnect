import { describe, expect, it } from "vitest";
import { guideLimit, parseGuide, toggled } from "@/lib/guide";
import { longDay } from "@/lib/long-day";
import { seasonOf, sunTimes } from "@/lib/sun";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const hm = (d: Date) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" }).format(d);

describe("daylight", () => {
  it("has equal-ish day and night at the equinox, and long summer days", () => {
    const length = (iso: string) => { const s = sunTimes(new Date(iso)); return (s.sunset.getTime() - s.sunrise.getTime()) / 3600000; };
    expect(length("2027-03-20T12:00:00Z")).toBeCloseTo(12.15, 0);
    expect(length("2027-06-21T12:00:00Z")).toBeGreaterThan(16.5);
    expect(length("2026-12-22T12:00:00Z")).toBeLessThan(7.75);
  });
  it("gives UK clock times, in GMT and in summer time", () => {
    const winter = sunTimes(new Date("2026-12-22T12:00:00Z"));
    expect(hm(winter.sunrise)).toMatch(/^08:2\d$|^08:3\d$/);
    expect(hm(winter.sunset)).toMatch(/^16:0\d$/);
    expect(hm(sunTimes(new Date("2027-06-21T12:00:00Z")).sunset)).toMatch(/^21:4\d$/);
  });
  it("uses the UK day just after midnight in summer", () => {
    // 00:30 on 1 July in the UK is still 30 June in UTC.
    expect(sunTimes(new Date("2027-06-30T23:30:00Z")).sunrise.toISOString().slice(0, 10)).toBe("2027-07-01");
  });
  it("knows the season", () => {
    expect(["2026-12-01", "2027-03-01", "2027-06-01", "2027-09-01"].map((d) => seasonOf(new Date(`${d}T12:00:00Z`)))).toEqual(["winter", "spring", "summer", "autumn"]);
  });
});

describe("today's date", () => {
  it("is written in Welsh on the Welsh site, on the UK day", () => {
    expect(longDay(new Date("2026-12-22T12:00:00Z"), "cy")).toBe("Dydd Mawrth 22 Rhagfyr");
    expect(longDay(new Date("2026-12-22T12:00:00Z"), "en")).toBe("Tuesday 22 December");
    expect(longDay(new Date("2027-06-30T23:30:00Z"), "cy")).toBe("Dydd Iau 1 Gorffennaf");
  });
});

describe("my guide", () => {
  it("ignores anything stored that isn't a list of place ids", () => {
    expect(parseGuide(null)).toEqual([]);
    expect(parseGuide("not json")).toEqual([]);
    expect(parseGuide('{"a":1}')).toEqual([]);
    expect(parseGuide(JSON.stringify([id(1), id(1), 5, "<script>"]))).toEqual([id(1)]);
  });
  it("adds newest first, removes, and stops at the limit", () => {
    expect(toggled([id(1)], id(2))).toEqual([id(2), id(1)]);
    expect(toggled([id(2), id(1)], id(2))).toEqual([id(1)]);
    const full = Array.from({ length: guideLimit }, (_, i) => id(i));
    expect(toggled(full, id(999))).toBe(full);
    expect(toggled(full, id(0))).toHaveLength(guideLimit - 1);
  });
});
