import { describe, expect, it } from "vitest";
import { boardFromLdb, cleanRailKey, fromNaptan, indicatorText, naptanUrl, railReasonFor, unavailableBoard } from "../../supabase/functions/_shared/transport";
import { boardState, clockTime, linkText, stationFor, stopLabel, trainBookingUrl, type Board, type RailStation } from "../../src/lib/travel";

const stop = (p: Record<string, unknown>, coordinates: unknown = [[-4.3105, 53.2565]]) => ({ geometry: { type: "MultiPoint", coordinates }, properties: p });

describe("NaPTAN stops", () => {
  it("asks DataMapWales for Anglesey and Bangor in latitude and longitude", () => {
    const u = new URL(naptanUrl());
    expect(u.searchParams.get("typeNames")).toBe("geonode:naptan_wales_feb_26");
    expect(u.searchParams.get("srsName")).toBe("EPSG:4326");
    expect(u.searchParams.get("bbox")).toContain("EPSG:27700");
  });
  it("maps a bus stop, spelling out its indicator", () => {
    const r = fromNaptan(stop({ atcocode: "541000123", commonname: "Bulkeley Square", indicator: "opp", street: "High Street", bearing: "se", stoptype: "BCT", status: "active", landmark: "null" }))!;
    expect(r).toMatchObject({ atco_code: "541000123", name: "Bulkeley Square", indicator: "opposite", street: "High Street", bearing: "SE", stop_type: "BCT", mode: "bus", lat: 53.2565, lon: -4.3105, landmark: null });
  });
  it("maps stations and the ferry terminal, and leaves out entrances, inactive stops and bad rows", () => {
    expect(fromNaptan(stop({ atcocode: "9100HLYHD", commonname: "Holyhead Rail Station", stoptype: "RLY", status: "active" }))!.mode).toBe("rail");
    expect(fromNaptan(stop({ atcocode: "9300HHD", commonname: "Holyhead Ferry Terminal", stoptype: "FER", status: "active" }))!.mode).toBe("ferry");
    expect(fromNaptan(stop({ atcocode: "9100HLYHD1", commonname: "Holyhead Station Entrance", stoptype: "RSE", status: "active" }))).toBeNull();
    expect(fromNaptan(stop({ atcocode: "541000999", commonname: "Old stop", stoptype: "BCT", status: "inactive" }))).toBeNull();
    expect(fromNaptan(stop({ atcocode: "bad code!", commonname: "X", stoptype: "BCT", status: "active" }))).toBeNull();
    expect(fromNaptan(stop({ atcocode: "541000124", commonname: "No place", stoptype: "BCT", status: "active" }, []))).toBeNull();
  });
  it("keeps indicators it doesn't recognise", () => {
    expect(indicatorText("Stop B")).toBe("Stop B");
    expect(indicatorText("nr")).toBe("near");
    expect(indicatorText(null)).toBeNull();
  });
});

describe("live departure boards", () => {
  const raw = {
    generatedAt: "2026-12-20T14:02:11.000Z", locationName: "Holyhead",
    nrccMessages: [{ Value: "<p>Buses replace trains between <b>Bangor</b> &amp; Llandudno Junction.</p>" }],
    trainServices: [
      { std: "14:20", etd: "On time", platform: "2", operator: "Transport for Wales", destination: [{ locationName: "Cardiff Central", via: "via Shrewsbury" }],
        subsequentCallingPoints: [{ callingPoint: [{ locationName: "Valley" }, { locationName: "Bangor (Gwynedd)" }] }] },
      { std: "14:45", etd: "14:52", operator: "Avanti West Coast", destination: [{ locationName: "London Euston" }], delayReason: "This train has been delayed by a signalling problem" },
      { std: "15:10", etd: "Cancelled", isCancelled: true, cancelReason: "This train has been cancelled because of a shortage of train crew", destination: [{ locationName: "Crewe" }] },
    ],
  };
  it("maps departures, delays, cancellations and calling points", () => {
    const b = boardFromLdb(raw);
    expect(b).toMatchObject({ status: "live", station: "Holyhead", generated_at: "2026-12-20T14:02:11.000Z" });
    expect(b.messages).toEqual(["Buses replace trains between Bangor & Llandudno Junction."]);
    expect(b.departures[0]).toMatchObject({ scheduled: "14:20", expected: "On time", platform: "2", destination: "Cardiff Central", via: "via Shrewsbury", cancelled: false, delayed: false, calling_at: ["Valley", "Bangor (Gwynedd)"] });
    expect(b.departures[1]).toMatchObject({ delayed: true, reason: "This train has been delayed by a signalling problem" });
    expect(b.departures[2]).toMatchObject({ cancelled: true, reason: expect.stringContaining("shortage of train crew") });
  });
  it("copes with an empty board", () => {
    expect(boardFromLdb({ generatedAt: "2026-12-20T23:59:00Z", trainServices: null }).departures).toEqual([]);
  });
  it("calls a board live only while it is fresh", () => {
    const b = boardFromLdb(raw) as Board;
    const at = Date.parse("2026-12-20T14:02:11.000Z");
    expect(boardState(b, at + 60_000, 300)).toBe("live");
    expect(boardState(b, at + 600_000, 300)).toBe("stale");
    expect(boardState(unavailableBoard("no_key") as Board, at, 300)).toBe("unavailable");
    expect(boardState(null, at, 300)).toBe("unavailable");
  });
  it("says why a board is unavailable", () => {
    expect(unavailableBoard("no_key")).toMatchObject({ status: "unavailable", departures: [], reason: "no_key" });
    expect(railReasonFor(401)).toBe("key_refused");
    expect(railReasonFor(403)).toBe("key_refused");
    expect(railReasonFor(429)).toBe("too_many_requests");
    expect(railReasonFor(503)).toBe("source_error");
    expect(railReasonFor(null)).toBe("source_unreachable");
  });
  it("tidies a pasted consumer key", () => {
    expect(cleanRailKey(' "abc123"\n')).toBe("abc123");
    expect(cleanRailKey("x-apikey: abc123")).toBe("abc123");
  });
});

describe("stop helpers", () => {
  const stations: RailStation[] = [
    { crs: "HHD", name_en: "Holyhead", name_cy: "Caergybi", on_island: true, sort: 1 },
    { crs: "BNG", name_en: "Bangor (Gwynedd)", name_cy: null, on_island: false, sort: 2 },
  ];
  it("links rail stops to their departure board", () => {
    expect(stationFor({ mode: "rail", name: "Bangor (Gwynedd) Rail Station" }, stations)?.crs).toBe("BNG");
    expect(stationFor({ mode: "rail", name: "Holyhead Rail Station" }, stations)?.crs).toBe("HHD");
    expect(stationFor({ mode: "bus", name: "Holyhead" }, stations)).toBeNull();
  });
  it("adds the indicator to the name when it helps", () => {
    expect(stopLabel({ name: "Bulkeley Square", name_cy: null, indicator: "opposite" }, "en")).toBe("Bulkeley Square (opposite)");
    expect(stopLabel({ name: "Bangor Bus Station Stand A", name_cy: null, indicator: "Stand A" }, "en")).toBe("Bangor Bus Station Stand A");
  });
});

describe("train booking", () => {
  it("links to Transport for Wales' home page in each language, with no tracking or deep link", () => {
    expect(new URL(trainBookingUrl.en).hostname).toBe("tfw.wales");
    expect(new URL(trainBookingUrl.cy).hostname).toBe("trc.cymru");
    for (const url of Object.values(trainBookingUrl)) {
      const { protocol, pathname, search, hash } = new URL(url);
      expect([protocol, pathname, search, hash]).toEqual(["https:", "/", "", ""]);
    }
  });
});

describe("clockTime", () => {
  it("uses the 24-hour clock on the island's time, winter and summer", () => {
    expect(clockTime("2026-12-23T17:31:00Z")).toBe("17:31");
    expect(clockTime("2026-07-01T17:31:00Z")).toBe("18:31");
    expect(clockTime("2026-12-23T00:05:00Z")).toBe("00:05");
  });
});

describe("linkText", () => {
  const link = { id: "1", category: "webcam" as const, title_en: "Lligwy beach", title_cy: "Traeth Lligwy", description_en: "The beach.", description_cy: null, url: "https://example.org/" };
  it("uses Welsh where there is some, and English otherwise", () => {
    expect(linkText(link, "cy")).toEqual({ title: "Traeth Lligwy", description: "The beach." });
    expect(linkText(link, "en").title).toBe("Lligwy beach");
  });
});
