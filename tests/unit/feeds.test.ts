import { describe, expect, it } from "vitest";
import {
  eventItems, excerpt, matchPlace, newsItems, parseIcal, parseXmlFeed, plainText, recurrenceFromRrule, zonedToUtc,
  type FeedSource,
} from "../../supabase/functions/_shared/feeds";

const source = (o: Partial<FeedSource> = {}): FeedSource => ({
  id: "s", kind: "rss", url: "https://example.org/feed", content: "news", excerpt_chars: 200, require_local_match: false,
  etag: null, last_modified: null, ...o,
});
const terms = [
  { term: "Anglesey", community: null },
  { term: "Menai Bridge", community: "menai-bridge" },
  { term: "Porthaethwy", community: "menai-bridge" },
  { term: "Holyhead", community: "holyhead" },
  { term: "Môn", community: null },
];

describe("feed parsing", () => {
  it("reads RSS with CDATA, entities and HTML summaries", () => {
    const xml = `<?xml version="1.0"?><rss version="2.0"><channel><title>Feed</title>
      <item><title><![CDATA[Lifeboat &amp; crew honoured]]></title><link>https://news.example/a?x=1&amp;y=2</link>
      <guid isPermaLink="false">id-1</guid><description>&lt;p&gt;Volunteers at &lt;b&gt;Holyhead&lt;/b&gt; were &amp;quot;thrilled&amp;quot;.&lt;/p&gt;</description>
      <pubDate>Sun, 20 Dec 2026 13:29:00 GMT</pubDate></item>
      <item><title>No link</title><link>javascript:alert(1)</link></item></channel></rss>`;
    const items = parseXmlFeed(xml);
    expect(items[0]).toEqual({
      ref: "id-1", title: "Lifeboat & crew honoured", link: "https://news.example/a?x=1&y=2",
      summary: 'Volunteers at Holyhead were "thrilled".', published: "2026-12-20T13:29:00.000Z",
    });
    expect(items[1]).toMatchObject({ ref: "No link", link: null });
  });

  it("reads Atom entries and their alternate links", () => {
    const xml = `<feed xmlns="http://www.w3.org/2005/Atom"><title>A</title>
      <entry><title type="html">Road closed</title><id>tag:x,2026:1</id><link rel="self" href="https://x/self"/>
      <link rel="alternate" href="https://x/post"/><updated>2026-12-19T09:00:00Z</updated><summary>A55 closed</summary></entry></feed>`;
    expect(parseXmlFeed(xml)).toEqual([{ ref: "tag:x,2026:1", title: "Road closed", link: "https://x/post", summary: "A55 closed", published: "2026-12-19T09:00:00.000Z" }]);
  });

  it("strips scripts and shortens excerpts at a word", () => {
    expect(plainText("<script>bad()</script>Hello <i>there</i>")).toBe("Hello there");
    expect(excerpt("one two three four five", 12)).toBe("one two…");
    expect(excerpt("short", 200)).toBe("short");
    expect(excerpt("anything", 0)).toBeNull();
  });

  it("reads iCalendar events in UK time, all-day dates, cancellations and folded lines", () => {
    const ics = [
      "BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:e1@hall", "SUMMARY:Film night\\, with tea", "DTSTART;TZID=Europe/London:20270715T193000",
      "DTEND;TZID=Europe/London:20270715T213000", "LOCATION:Neuadd\\, Llan", "DESCRIPTION:A long line that is fol", " ded here", "RRULE:FREQ=MONTHLY;BYDAY=3TH",
      "URL:https://hall.example/film", "END:VEVENT",
      "BEGIN:VEVENT", "UID:e2", "SUMMARY:Show", "DTSTART;VALUE=DATE:20270101", "DTEND;VALUE=DATE:20270102", "STATUS:CANCELLED", "END:VEVENT",
      "BEGIN:VEVENT", "UID:e3", "SUMMARY:Utc", "DTSTART:20270115T100000Z", "END:VEVENT", "END:VCALENDAR",
    ].join("\r\n");
    const [a, b, c] = parseIcal(ics);
    expect(a).toMatchObject({ uid: "e1@hall", summary: "Film night, with tea", location: "Neuadd, Llan", description: "A long line that is folded here",
      start: { utc: "2027-07-15T18:30:00.000Z", allDay: false }, url: "https://hall.example/film", cancelled: false });
    expect(b).toMatchObject({ start: { utc: "2027-01-01T00:00:00.000Z", allDay: true }, cancelled: true });
    expect(c.start).toEqual({ utc: "2027-01-15T10:00:00.000Z", allDay: false });
    expect(zonedToUtc(2027, 3, 28, 12).toISOString()).toBe("2027-03-28T11:00:00.000Z");
  });

  it("keeps only repeating patterns the site can show", () => {
    expect(recurrenceFromRrule("FREQ=WEEKLY;UNTIL=20271231T000000Z")).toEqual({ recurrence: "weekly", until: "2027-12-31" });
    expect(recurrenceFromRrule("FREQ=WEEKLY;INTERVAL=2")).toEqual({ recurrence: "fortnightly", until: null });
    expect(recurrenceFromRrule("FREQ=MONTHLY;BYDAY=1SA").recurrence).toBe("monthly_weekday");
    expect(recurrenceFromRrule("FREQ=MONTHLY;BYMONTHDAY=15").recurrence).toBe("monthly_date");
    expect(recurrenceFromRrule("FREQ=WEEKLY;BYDAY=MO,WE").recurrence).toBe("none");
    expect(recurrenceFromRrule("FREQ=DAILY;COUNT=3").recurrence).toBe("none");
  });
});

describe("keeping feeds local", () => {
  it("matches whole place names, accents optional, longest first", () => {
    expect(matchPlace("Fire at Menai Bridge pier", terms)).toEqual({ matched: true, community: "menai-bridge" });
    expect(matchPlace("Gŵyl Ynys Mon", terms)).toEqual({ matched: true, community: null });
    expect(matchPlace("Holyheadland festival", terms).matched).toBe(false);
    expect(matchPlace("Monday market in Bangor", terms).matched).toBe(false);
  });

  it("drops regional stories that don't mention Anglesey when the source asks", () => {
    const raw = [
      { ref: "1", title: "Assault in Conwy", link: null, summary: "", published: null },
      { ref: "2", title: "New ferry for Holyhead", link: "https://x/2", summary: "x".repeat(500), published: null },
    ];
    const { items, skipped } = newsItems(source({ require_local_match: true }), raw, terms);
    expect(skipped).toBe(1);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ ref: "2", community: "holyhead" });
    expect(items[0].summary!.length).toBeLessThanOrEqual(200);
    expect(newsItems(source({ excerpt_chars: 0 }), raw, terms).items[0].summary).toBeNull();
  });

  it("keeps upcoming and still-repeating calendar events only", () => {
    const now = new Date("2027-01-10T12:00:00Z");
    const ev = (uid: string, start: string, rrule: string | null = null) => ({
      uid, summary: `Event ${uid}`, description: "", location: "Holyhead", url: null, start: { utc: start, allDay: false }, end: null, cancelled: false, rrule,
    });
    const { items, skipped } = eventItems(source({ kind: "ical", content: "events" }),
      [ev("past", "2026-12-01T10:00:00Z"), ev("weekly", "2026-11-01T10:00:00Z", "FREQ=WEEKLY"), ev("next", "2027-02-01T10:00:00Z")], terms, now);
    expect(items.map((i) => i.ref)).toEqual(["weekly", "next"]);
    expect(skipped).toBe(1);
    expect(items[0]).toMatchObject({ recurrence: "weekly", community: "holyhead", venue: "Holyhead" });
  });
});
