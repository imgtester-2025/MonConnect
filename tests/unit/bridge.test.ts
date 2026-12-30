import { describe, expect, it } from "vitest";
import { bridgeAlerts, restriction } from "../../supabase/functions/_shared/bridge";

const now = Date.parse("2026-12-30T08:00:00Z");
const item = (title: string, { ref = "R1", id = 596859, start = "29/12/2026 20:52" } = {}) => `<item><title>${title}</title>
  <link>https://traffic.wales/road-traffic-alerts/${id}</link>
  <description>Description: ${title}, Start time: ${start} , Expected end time:  30/12/2026 12:52, Severity: Slight, Source: Welsh Government, Last updated: 29/12/2026 20:52</description>
  <pubDate>Tue, 29 Dec 2026 20:52:30 +0000</pubDate><guid isPermaLink="false">${ref}</guid></item>`;
const feed = (...items: string[]) => `<?xml version="1.0"?><rss version="2.0"><channel><title>Traffic Wales</title>${items.join("")}</channel></rss>`;
const wind = "A55 : Both directions : Britannia Bridge : Speed limit 30 mph : Due to high winds : Until further notice";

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
});
