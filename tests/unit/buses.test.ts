import { describe, expect, it } from "vitest";
import { busFeedUrl, cleanKey, liveBuses, parseSiriVm, reasonFor, unavailableBuses } from "../../supabase/functions/_shared/buses";
import { ageParts, busesToShow, type BusFeed } from "../../src/lib/travel";

const now = Date.parse("2026-12-20T21:25:00Z");
const activity = (o: { at: string; vehicle?: string; line?: string; lat?: number; lon?: number; extra?: string }) => `
  <VehicleActivity><RecordedAtTime>${o.at}</RecordedAtTime><MonitoredVehicleJourney>
    <LineRef>${o.line ?? "4"}</LineRef><DirectionRef>Outbound</DirectionRef><PublishedLineName>${o.line ?? "4"}</PublishedLineName>
    <OperatorRef>acym</OperatorRef><DestinationName>Holyhead_Bus_Station &amp; Port</DestinationName>
    <VehicleLocation><Longitude>${o.lon ?? -4.3}</Longitude><Latitude>${o.lat ?? 53.25}</Latitude></VehicleLocation>
    ${o.extra ?? ""}<VehicleRef>${o.vehicle ?? "0690"}</VehicleRef></MonitoredVehicleJourney></VehicleActivity>`;
const siri = (...a: string[]) => `<Siri xmlns="http://www.siri.org.uk/siri"><ServiceDelivery><VehicleMonitoringDelivery>${a.join("")}</VehicleMonitoringDelivery></ServiceDelivery></Siri>`;

describe("Bus Open Data Service positions", () => {
  it("forgives a key pasted with spaces, quotes or its parameter name", () => {
    expect(cleanKey(' "abc123"\n')).toBe("abc123");
    expect(cleanKey("api_key=abc123")).toBe("abc123");
    expect(cleanKey("  ")).toBe("");
  });
  it("says why there are no positions", () => {
    expect(reasonFor(401)).toBe("key_refused");
    expect(reasonFor(503)).toBe("source_error");
    expect(reasonFor(null)).toBe("source_unreachable");
  });
  it("asks for the island's area and keeps the key in the query", () => {
    const u = new URL(busFeedUrl("https://data.bus-data.dft.gov.uk/api/v1/datafeed/", "k"));
    expect(u.searchParams.get("boundingBox")).toBe("-4.75,53.12,-4.03,53.44");
    expect(u.searchParams.get("api_key")).toBe("k");
  });
  it("reads a SIRI-VM vehicle, tidying names and codes", () => {
    const [a] = parseSiriVm(siri(activity({ at: "2026-12-20T21:24:00+00:00", extra: "<Bearing>91.4</Bearing>" })));
    expect(a).toEqual({
      vehicle: "0690", operator: "ACYM", line: "4", direction: "outbound", destination: "Holyhead Bus Station & Port",
      lat: 53.25, lon: -4.3, bearing: 91, recorded_at: "2026-12-20T21:24:00.000Z",
    });
  });
  it("skips vehicles with no time, no position or no line", () => {
    expect(parseSiriVm(siri(activity({ at: "not a time" })))).toEqual([]);
    expect(parseSiriVm(siri(activity({ at: "2026-12-20T21:24:00Z", lat: 0, lon: 0 })))).toEqual([]);
    expect(parseSiriVm(siri(activity({ at: "2026-12-20T21:24:00Z", line: "" })))).toEqual([]);
  });
  it("drops old and far-away positions, keeps each bus's latest report and sorts by line", () => {
    const acts = parseSiriVm(siri(
      activity({ at: "2026-12-20T21:24:30Z", vehicle: "A", line: "62" }),
      activity({ at: "2026-12-20T21:22:00Z", vehicle: "A", line: "62" }),
      activity({ at: "2026-12-20T21:20:00Z", vehicle: "B", line: "4A" }),
      activity({ at: "2026-12-20T18:27:49Z", vehicle: "C", line: "5" }),
      activity({ at: "2026-12-20T21:24:00Z", vehicle: "D", lat: 53.48 }),
      activity({ at: "2026-12-20T21:40:00Z", vehicle: "E" }),
    ));
    const buses = liveBuses(acts, now, 300);
    expect(buses.map((b) => [b.vehicle, b.age_seconds])).toEqual([["B", 300], ["A", 30]]);
  });
  it("says unavailable without inventing vehicles", () => {
    expect(unavailableBuses("no_key")).toMatchObject({ status: "unavailable", vehicles: [], reason: "no_key" });
  });
});

describe("Bus map states", () => {
  const feed: BusFeed = {
    status: "live", generated_at: "2026-12-20T21:25:00Z", source: "BODS",
    vehicles: [
      { vehicle: "A", operator: "ACYM", line: "4", direction: null, destination: null, lat: 53.2, lon: -4.3, bearing: null, recorded_at: "", age_seconds: 30 },
      { vehicle: "B", operator: "ACYM", line: "62", direction: null, destination: null, lat: 53.3, lon: -4.4, bearing: null, recorded_at: "", age_seconds: 200 },
    ],
  };
  it("marks recent buses live and older ones last seen", () => {
    expect(busesToShow(feed, now, 120, 300).map((v) => [v.bus.vehicle, v.live])).toEqual([["A", true], ["B", false]]);
  });
  it("ages positions while the page stays open, and drops them past the limit", () => {
    expect(busesToShow(feed, now + 120_000, 120, 300).map((v) => [v.bus.vehicle, v.age, v.live])).toEqual([["A", 150, false]]);
    expect(busesToShow({ ...feed, status: "unavailable" }, now, 120, 300)).toEqual([]);
  });
  it("words ages simply", () => {
    expect(ageParts(5)).toEqual({ unit: "now", n: 0 });
    expect(ageParts(40)).toEqual({ unit: "s", n: 40 });
    expect(ageParts(185)).toEqual({ unit: "min", n: 3 });
  });
});
