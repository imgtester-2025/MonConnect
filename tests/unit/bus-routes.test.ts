import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { busStopNow, clock, findRoutes, islandNow, journeysFrom, onRoute, runsOn, stopsOf, type BusRoute, type LiveStop, type RouteIndex, type RouteSummary, type Service } from "../../src/lib/bus-routes";
import { csvLine, lastRun, minutes, placeAt, simplify, stopPlace } from "../../scripts/bus-routes.mjs";

const weekdays: Service = { days: "1111100", from: "2026-12-21", to: "2027-01-03", add: ["2026-12-27"], remove: ["2026-12-25"] };
const route: BusRoute = {
  id: "x-1", line: "1", noc: "X", operator: "X", published: "2026-12-22", until: "2027-01-01",
  stops: { A: ["A", 53.2, -4.3], B: ["B", 53.21, -4.3], C: ["C", 53.22, -4.3], D: ["D", 53.23, -4.3] },
  services: [weekdays],
  directions: [{
    id: "0", from: { en: "A", cy: "A" }, to: { en: "C", cy: "C" }, via: [],
    patterns: [
      { to: { en: "C", cy: "C" }, stops: ["A", "B", "C"], no_board: [2], timings: [[0, 5, 12], [0, 6, 15]], trips: [[0, 480, 0], [0, 1438, 1]], path: null },
      { to: { en: "A", cy: "A" }, stops: ["A", "D", "C", "A"], no_board: [], timings: [[0, 3, 9, 20]], trips: [[0, 540, 0]], path: null },
    ],
  }],
};

describe("bus timetables", () => {
  it("runs a service on its weekdays, plus extra dates, minus cancelled ones", () => {
    expect(runsOn(weekdays, "2026-12-24")).toBe(true);
    expect(runsOn(weekdays, "2026-12-25")).toBe(false);
    expect(runsOn(weekdays, "2026-12-26")).toBe(false);
    expect(runsOn(weekdays, "2026-12-27")).toBe(true);
    expect(runsOn(weekdays, "2027-01-04")).toBe(false);
  });
  it("lists departures from a stop in time order, never from where a bus ends", () => {
    const d = route.directions[0];
    expect(journeysFrom(route, d, "A", "2026-12-22").map((j) => j.at)).toEqual([480, 540, 1438]);
    expect(journeysFrom(route, d, "B", "2026-12-22").map((j) => clock(j.at))).toEqual(["08:05", "00:04"]);
    expect(journeysFrom(route, d, "C", "2026-12-22").map((j) => j.at)).toEqual([549]);
    expect(journeysFrom(route, d, "A", "2026-12-25")).toEqual([]);
    expect(journeysFrom(route, d, "B", "2026-12-22")[0].calls).toEqual([{ stop: "B", at: 485 }, { stop: "C", at: 492 }]);
  });
  it("merges a direction's stops in travel order", () => {
    expect(stopsOf(route.directions[0])).toEqual(["A", "D", "B", "C"]);
  });
  it("uses the island's own date and time", () => {
    expect(islandNow(Date.parse("2026-07-01T23:30:00Z"))).toEqual({ date: "2026-07-02", minutes: 30 });
    expect(islandNow(Date.parse("2026-12-22T00:05:00Z"))).toEqual({ date: "2026-12-22", minutes: 5 });
  });
  it("matches a live bus by operator and line", () => {
    expect(onRoute({ operator: "ACYM", line: "4a" }, { noc: "ACYM", line: "4A" })).toBe(true);
    expect(onRoute({ operator: "ACYM", line: "4" }, { noc: "ACYM", line: "4A" })).toBe(false);
    expect(onRoute({ operator: "LLCO", line: "4A" }, { noc: "ACYM", line: "4A" })).toBe(false);
  });
});

describe("the stop a live bus is at", () => {
  const routes = [{ id: "x-1", line: "1", noc: "X" }] as RouteSummary[];
  const stops: LiveStop[] = [
    ["Square", "Holyhead", "Caergybi", 53.3, -4.6, ["x-1"]],
    ["Side Street", null, null, 53.3005, -4.6, []],
  ];
  const bus = { operator: "X", line: "1", lat: 53.3, lon: -4.6 };
  it("says at when close and near when further, in either language", () => {
    expect(busStopNow(bus, true, stops, routes, "en")).toEqual({ at: true, stop: "Square, Holyhead" });
    expect(busStopNow({ ...bus, lat: 53.302 }, true, stops, routes, "cy")).toEqual({ at: false, stop: "Square, Caergybi" });
  });
  it("only says near when the report is old", () => {
    expect(busStopNow(bus, false, stops, routes, "en")?.at).toBe(false);
  });
  it("keeps to the bus's own route, or any stop when the route isn't known", () => {
    const there = { ...bus, lat: 53.3005 };
    expect(busStopNow(there, true, stops, routes, "en")?.stop).toBe("Square, Holyhead");
    expect(busStopNow({ ...there, line: "9" }, true, stops, routes, "en")).toEqual({ at: true, stop: "Side Street" });
  });
  it("names nothing when no stop is near or the stops didn't load", () => {
    expect(busStopNow({ ...bus, lat: 53.4 }, true, stops, routes, "en")).toBeNull();
    expect(busStopNow(bus, true, [], routes, "en")).toBeNull();
  });
});

describe("timetable import", () => {
  it("names a stop without its stand, and its place only once", () => {
    expect(stopPlace("Bangor Bus Station Stand D", 53.22815, -4.12624)).toEqual({ name: "Bangor Bus Station", place: null });
    expect(stopPlace("Post Office", 53.28249, -4.21656)).toEqual({ name: "Post Office", place: { en: "Pentraeth", cy: "Pentraeth" } });
  });
  it("reads quoted CSV and times past midnight", () => {
    expect(csvLine('OP1,"Jones, ""Llew""",EN')).toEqual(["OP1", 'Jones, "Llew"', "EN"]);
    expect(minutes("24:10:00")).toBe(1450);
  });
  it("finds the last date a service really runs", () => {
    expect(lastRun(weekdays)).toBe("2027-01-01");
    expect(lastRun({ ...weekdays, days: "0000000", add: [] })).toBeNull();
  });
  it("names nearby places and leaves the open country unnamed", () => {
    expect(placeAt(53.312, -4.633)).toEqual({ en: "Holyhead", cy: "Caergybi" });
    expect(placeAt(53.0, -4.0)).toBeNull();
  });
  it("simplifies a line without losing its corners", () => {
    expect(simplify([[53, -4], [53.001, -4], [53.002, -4], [53.002, -3.99]])).toEqual([[53, -4], [53.002, -4], [53.002, -3.99]]);
  });
});

describe("the committed timetables", () => {
  const read = (name: string) => JSON.parse(readFileSync(`public/data/bus/${name}.json`, "utf8"));
  const index = read("routes") as RouteIndex;
  it("has a complete file for every listed route", () => {
    expect(index.routes.length).toBeGreaterThanOrEqual(10);
    for (const r of index.routes) {
      expect(existsSync(`public/data/bus/${r.id}.json`), r.id).toBe(true);
      const full = read(r.id) as BusRoute;
      for (const d of full.directions) for (const p of d.patterns) {
        for (const s of p.stops) expect(full.stops[s], `${r.id} ${s}`).toBeDefined();
        for (const x of p.timings) expect(x.length).toBe(p.stops.length);
        for (const [service, , timing] of p.trips) expect(full.services[service] && p.timings[timing]).toBeDefined();
      }
    }
  });
  it("has a name and position for every stop a listed route uses in the live bus area", () => {
    const live = read("live-stops") as LiveStop[];
    const ids = new Set(live.flatMap((s) => s[5]));
    for (const r of index.routes) expect(ids.has(r.id), r.id).toBe(true);
    for (const [name, , , lat, lon] of live) expect(name.length > 0 && lat > 53 && lat < 54 && lon > -5 && lon < -4).toBe(true);
  });
  it("can be searched by number and by place in either language", () => {
    expect(findRoutes(index.routes, "4a").every((r) => r.line.startsWith("4A"))).toBe(true);
    expect(findRoutes(index.routes, "caergybi")).toEqual(findRoutes(index.routes, "holyhead"));
  });
});
