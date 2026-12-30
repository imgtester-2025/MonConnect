import { describe, expect, it } from "vitest";
import { islandAlerts, onAnglesey, restriction } from "../../supabase/functions/_shared/bridge";
import { speedLimit } from "@/lib/travel";

const bridgeAlerts = (...a: Parameters<typeof islandAlerts>) => islandAlerts(...a).alerts;
const now = Date.parse("2026-12-30T08:00:00Z");
const item = (title: string, { ref = "R1", id = 596859, start = "29/12/2026 20:52", point = "53.216312 -4.186006" } = {}) => `<item><title>${title}</title>
  <link>https://traffic.wales/road-traffic-alerts/${id}</link>
  <description>Description: ${title}, Start time: ${start} , Expected end time:  30/12/2026 12:52, Severity: Slight, Source: Welsh Government, Last updated: 29/12/2026 20:52</description>
  <pubDate>Tue, 29 Dec 2026 20:52:30 +0000</pubDate><guid isPermaLink="false">${ref}</guid><georss:point>${point}</georss:point></item>`;
const feed = (...items: string[]) => `<?xml version="1.0"?><rss version="2.0"><channel><title>Traffic Wales</title>${items.join("")}</channel></rss>`;
const wind = "A55 : Both directions : Britannia Bridge : Speed limit 30 mph : Due to high winds : Until further notice";

describe("speed limit signs", () => {
  it("reads only a speed limit, never a wind speed or an odd number", () => {
    expect(speedLimit("Speed limit 30 mph : Due to high winds : Until further notice")).toBe(30);
    expect(speedLimit("Eastbound : 50 mph speed limit : Lane closed")).toBe(50);
    for (const t of ["Winds over 40 mph", "Speed limit 35 mph", "Speed limit removed", "Lane closed"]) expect(speedLimit(t)).toBeNull();
  });
});

describe("Britannia Bridge alerts", () => {
  it("keeps Traffic Wales's words, without the road and place", () => {
    expect(bridgeAlerts(feed(item(wind)), null, now)).toEqual([{
      ref: "R1", text_en: "Speed limit 30 mph : Due to high winds : Until further notice", text_cy: null,
      link_en: "https://traffic.wales/road-traffic-alerts/596859", link_cy: null, updated_at: "2026-12-29T20:52:00.000Z",
    }]);
    expect(restriction("A55 : Westbound : Britannia Bridge : Lane closed :")).toBe("Westbound : Lane closed");
    expect(restriction("A55 : Britannia Bridge")).toBe("A55 : Britannia Bridge");
  });
  it("adds the Welsh wording for the same alert only", () => {
    const cy = feed(item("A55 : Y ddau gyfeiriad : Pont Britannia : Terfyn cyflymder 30 mya", { ref: "other" }), item("A55 : Pont Britannia : Arall", { ref: "x", id: 1 }));
    expect(bridgeAlerts(feed(item(wind)), cy, now)[0].text_cy).toBe("Terfyn cyflymder 30 mya");
    expect(bridgeAlerts(feed(item(wind)), "<html>error</html>", now)[0].text_cy).toBeNull();
  });
  it("leaves out other places, alerts that have cleared and ones that haven't started", () => {
    expect(bridgeAlerts(feed(
      item("A55 : Eastbound : J8 Ael y Bowl : Lane closed"),
      item("A55 : Now clear : Both directions : Britannia Bridge"),
      item(wind, { start: "31/12/2026 20:00" }),
    ), null, now)).toEqual([]);
    expect(bridgeAlerts(feed(), null, now)).toEqual([]);
  });
  it("refuses an answer that isn't a whole feed, so it never reads as no restrictions", () => {
    for (const bad of ["", "<html>Just a moment</html>", '<rss version="2.0"><channel>']) expect(() => bridgeAlerts(bad, null, now)).toThrow();
  });
  it("lists other incidents on the island and the Menai Bridge with their road and place, and none from the mainland", () => {
    const title = "A55 : Eastbound : J5 Treban to J6 Nant Turnpike : Collision : Lane closed :";
    const got = islandAlerts(feed(
      item(wind), item(title, { ref: "a", id: 2, point: "53.2617 -4.4500" }),
      item("A5 : Menai Suspension Bridge : Closed", { ref: "b", id: 3, point: "53.2190 -4.1625" }),
      item("A55 : Westbound : J11 Llys y Gwynt : Collision", { ref: "c", id: 4, point: "53.1990 -4.0990" }),
      item("A487 : Caernarfon : Road closed", { ref: "d", id: 5, point: "53.1410 -4.2770" }),
    ), null, now);
    expect(got.alerts).toHaveLength(1);
    expect(got.roads.map((r) => r.text_en)).toEqual(["A55 : Eastbound : J5 Treban to J6 Nant Turnpike : Collision : Lane closed", "A5 : Menai Suspension Bridge : Closed"]);
  });
  it("knows the island from the mainland", () => {
    for (const [lat, lon] of [[53.309, -4.633], [53.22, -4.2], [53.264, -4.092], [53.166, -4.36], [53.41, -4.35]]) expect(onAnglesey({ lat, lon })).toBe(true);
    for (const [lat, lon] of [[53.227, -4.13], [53.187, -4.205], [53.141, -4.277], [53.208, -4.172], [53.28, -3.83], [51.5, -4.2]]) expect(onAnglesey({ lat, lon })).toBe(false);
  });
});
