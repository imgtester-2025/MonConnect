import { describe, expect, it } from "vitest";
import { cadwEvent, cadwListing, readEventPage, robotsAllow, schemaDate, schemaEvents, ucheldreEvents } from "../../supabase/functions/_shared/event-pages";

const terms = [{ term: "Holyhead", community: "holyhead" }, { term: "Beaumaris", community: "beaumaris" }];
const now = new Date("2026-12-27T09:00:00Z");

const card = (slug: string, type: string, title: string, when: string) =>
  `<div class=event><a class=separateEvent href="https://ucheldre.org/event/${slug}/" > <div class="type${type} "><div class=typetitledateflex>${type} </div></div>` +
  `<div class="etitle h5"><div class=typetitledateflex>${title}</div> </div><div class="date"><div class=typetitledateflex>${when}</div> </div></a></div>`;
const time = (t: string) => `<span class="time">${t}</span>`;

describe("Ucheldre Centre", () => {
  it("works out the year from the weekday, in UK time", () => {
    const { items, complete } = ucheldreEvents(
      card("hay-fever", "Broadcasts", "NT Live: Hay Fever", `Thursday 14 January ${time("7:00 pm")}`) +
      card("tosca", "Opera", "Tosca &#8211; Live", `Wednesday 5 May ${time("7:00 pm")}`) +
      card("kitchen", "Exhibitions", "Laurie Kitchen", `Tuesday 1 December ${time("10:00 am")} - Sunday 31 January ${time("5:00 pm")}`), terms, now);
    expect(complete).toBe(true);
    expect(items.map((i) => [i.title, i.starts_at, i.ends_at, i.category])).toEqual([
      ["NT Live: Hay Fever", "2027-01-14T19:00:00.000Z", null, "arts"],
      ["Tosca – Live", "2027-05-05T18:00:00.000Z", null, "music"],
      ["Laurie Kitchen", "2026-12-01T10:00:00.000Z", "2027-01-31T17:00:00.000Z", "arts"],
    ]);
    expect(items[0]).toMatchObject({ community: "holyhead", summary: null, link: "https://ucheldre.org/event/hay-fever/" });
  });

  it("leaves out a date it can't be sure of, and says the read was incomplete", () => {
    const r = ucheldreEvents(card("odd", "Music", "Odd one", "Date to be confirmed") + card("ok", "Music", "Good one", `Thursday 14 January ${time("7:00 pm")}`), terms, now);
    expect(r).toMatchObject({ skipped: 1, complete: false });
    expect(r.items).toHaveLength(1);
    const weekly = card("yoga", "Classes", "Gentle Yoga", "Monday 5:45pm").replace("/event/", "/recurringevent/");
    expect(ucheldreEvents(card("ok", "Music", "Good one", `Thursday 14 January ${time("7:00 pm")}`) + weekly, terms, now)).toMatchObject({ skipped: 1, complete: true });
  });
});

describe("Cadw", () => {
  const teaser = (href: string, title: string, site: string) =>
    `<a class="teaser__link" href="${href}"><span class="h3 teaser__heading">${title}</span><div class="teaser__tag">${site}</div></a>`;
  const row = (day: string, times: string) => `<tr><td headers="times-day" class="times__day">${day}</td><td class="times__time"><div>${times}</div></td></tr>`;
  const page = `<table>${["Mon 5 Apr 2027", "Tue 6 Apr 2027", "Sat 10 Apr 2027"].map((d) => row(d, "10:00 - 15:00")).join("")}</table>` +
    `<td class="price__category">Adult </td><td class="price__standard"><div>£10.40</div></td>`;

  it("keeps only sites on Anglesey", () => {
    const { cards, local } = cadwListing(teaser("/a", "Knights", "Beaumaris Castle") + teaser("/b", "Trail", "Chepstow Castle") + teaser("/c", "Solstice", "Bryn Celli Ddu Chambered Tomb"));
    expect(cards).toBe(3);
    expect(local.map((c) => c.url)).toEqual(["https://cadw.gov.wales/a", "https://cadw.gov.wales/c"]);
  });

  it("joins days in a row, and the entry stays the same as days pass", () => {
    const c = { url: "https://cadw.gov.wales/a", title: "Knights", site: "Beaumaris Castle" };
    const items = cadwEvent(page, c, terms, now);
    expect(items.map((i) => [i.ref, i.starts_at, i.ends_at])).toEqual([
      ["https://cadw.gov.wales/a#2027-04-06", "2027-04-05T09:00:00.000Z", "2027-04-06T14:00:00.000Z"],
      ["https://cadw.gov.wales/a#2027-04-10", "2027-04-10T09:00:00.000Z", "2027-04-10T14:00:00.000Z"],
    ]);
    expect(items[0]).toMatchObject({ price: "£10.40", free: false, community: "beaumaris", venue: "Beaumaris Castle" });
    expect(cadwEvent(page.replace(/<tr>.*?<\/tr>/, ""), c, terms, now)[0].ref).toBe(items[0].ref);
  });

  it("reads the event's own page, and fails when the listing no longer looks right", async () => {
    const source = { url: "https://cadw.gov.wales/list", reader: "cadw", require_local_match: false };
    const get = async (url: string) => (url.endsWith("/list") ? teaser("/a", "Knights", "Beaumaris Castle") + teaser("/b", "Trail", "Chepstow Castle") : page);
    expect(await readEventPage(source, get, terms, now)).toMatchObject({ skipped: 1, complete: true, items: [{ title: "Knights" }, { title: "Knights" }] });
    const none = await readEventPage(source, async () => teaser("/b", "Trail", "Chepstow Castle"), terms, now);
    expect(none).toMatchObject({ items: [], complete: true });
    await expect(readEventPage(source, async () => "<html>new design</html>", terms, now)).rejects.toThrow(/layout/);
  });
});

describe("event markup", () => {
  it("reads schema.org events, wherever they sit in the data", () => {
    const html = `<script type="application/ld+json">${JSON.stringify({ "@graph": [
      { "@type": "MusicEvent", name: "Choir night", startDate: "2027-03-01T19:30", url: "/choir", location: { name: "Town Hall", address: { addressLocality: "Holyhead" } }, offers: [{ price: "5" }] },
      { "@type": "Event", name: "Beach clean", startDate: "2027-04-02", isAccessibleForFree: true, eventStatus: "https://schema.org/EventCancelled" },
      { "@type": "Event", name: "Old news", startDate: "2025-04-02" },
    ] })}</script>`;
    const r = schemaEvents(html, "https://hall.example/events", terms, false, now);
    expect(r).toMatchObject({ skipped: 1, complete: true });
    expect(r.items[0]).toMatchObject({ title: "Choir night", starts_at: "2027-03-01T19:30:00.000Z", link: "https://hall.example/choir", venue: "Town Hall", community: "holyhead", price: "£5" });
    expect(r.items[1]).toMatchObject({ all_day: true, free: true, cancelled: true, starts_at: "2027-04-01T23:00:00.000Z" });
  });

  it("understands dates with and without an offset", () => {
    expect(schemaDate("2027-06-01T19:00:00+01:00")).toEqual({ utc: "2027-06-01T18:00:00.000Z", allDay: false });
    expect(schemaDate("1 June")).toBeNull();
  });
});

describe("robots.txt", () => {
  it("follows the longest matching rule", () => {
    const robots = "User-agent: *\nDisallow: /search/\nDisallow: /wp-admin/\nAllow: /wp-admin/ajax\n\nUser-agent: badbot\nDisallow: /";
    expect(robotsAllow(robots, "/all-events/")).toBe(true);
    expect(robotsAllow(robots, "/search/x")).toBe(false);
    expect(robotsAllow(robots, "/wp-admin/ajax")).toBe(true);
    expect(robotsAllow("User-agent: monconnect-feeds\nDisallow: /\n\nUser-agent: *\nAllow: /", "/")).toBe(false);
    expect(robotsAllow("", "/")).toBe(true);
  });
});
