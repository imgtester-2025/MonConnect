import { describe, expect, it } from "vitest";
import { arrivesNextDay, holyheadNow, recentlyChecked, sailingsOn, type FerrySailing } from "@/lib/ferries";

const s = (departs: string, first_date: string, last_date: string | null, direction: FerrySailing["direction"] = "from_holyhead"): FerrySailing =>
  ({ id: departs + first_date, operator_id: "o", direction, departs, arrives: "07:30:00", first_date, last_date, checked_on: "2026-12-23" });

describe("ferry times", () => {
  const all = [s("22:15:00", "2026-12-23", "2026-12-23"), s("04:00:00", "2026-12-23", "2026-12-24"), s("02:10:00", "2027-01-05", null), s("04:30:00", "2026-12-23", null, "to_holyhead")];
  it("lists only what runs on the date and direction, in order", () => {
    expect(sailingsOn(all, "from_holyhead", "2026-12-23").map((x) => x.departs)).toEqual(["04:00:00", "22:15:00"]);
    expect(sailingsOn(all, "from_holyhead", "2026-12-24").map((x) => x.departs)).toEqual(["04:00:00"]);
    expect(sailingsOn(all, "from_holyhead", "2026-12-25")).toEqual([]);
    expect(sailingsOn(all, "from_holyhead", "2027-06-01").map((x) => x.departs)).toEqual(["02:10:00"]);
  });
  it("knows when a sailing arrives the next day", () => {
    expect(arrivesNextDay({ departs: "22:15:00", arrives: "02:00:00" })).toBe(true);
    expect(arrivesNextDay({ departs: "04:00:00", arrives: "07:30:00" })).toBe(false);
  });
  it("stops trusting times that have not been checked for too long", () => {
    expect(recentlyChecked(all[0], "2027-02-06", 45)).toBe(true);
    expect(recentlyChecked(all[0], "2027-02-07", 45)).toBe(false);
  });
  it("uses the date in Holyhead, in summer time too", () => {
    expect(holyheadNow(new Date("2027-06-30T23:30:00Z"))).toEqual({ date: "2027-07-01", time: "00:30" });
    expect(holyheadNow(new Date("2026-12-24T00:05:00Z"))).toEqual({ date: "2026-12-24", time: "00:05" });
  });
});
