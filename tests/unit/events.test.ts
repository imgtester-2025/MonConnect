import { describe, expect, it } from "vitest";
import { buildIcs, draftProblems, formatEventWhen, groupByDay, hostOf, isoToUkLocal, localDay, osmSearchLink, pick, runningLast, smallPoster, sourceName, ukLocalToIso } from "@/lib/events";
import { cy } from "@/lib/i18n/cy";
import { en } from "@/lib/i18n/en";

describe("What's On helpers", () => {
  it("falls back to the other language when only one title exists", () => {
    expect(pick({ title_en: null, title_cy: "Noson Lawen" }, "title", "en")).toBe("Noson Lawen");
    expect(pick({ title_en: "Quiz", title_cy: "Cwis" }, "title", "cy")).toBe("Cwis");
  });

  it("treats form times as UK time either side of the clock change", () => {
    expect(ukLocalToIso("2027-07-15T19:30")).toBe("2027-07-15T18:30:00.000Z");
    expect(ukLocalToIso("2027-01-15T19:30")).toBe("2027-01-15T19:30:00.000Z");
    expect(isoToUkLocal("2027-07-15T18:30:00.000Z")).toBe("2027-07-15T19:30");
    expect(ukLocalToIso("not a date")).toBeNull();
  });

  it("groups dates by UK calendar day and formats ranges", () => {
    const rows = [{ occ_start: "2027-07-15T22:30:00Z" }, { occ_start: "2027-07-16T09:00:00Z" }, { occ_start: "2027-07-16T23:30:00Z" }];
    expect(groupByDay(rows).map(([d, l]) => [d, l.length])).toEqual([["2027-07-15", 1], ["2027-07-16", 1], ["2027-07-17", 1]]);
    // An event that began before today sits at the end of today, not under its first day.
    expect(groupByDay(rows, "2027-07-16").map(([d, l]) => [d, l.length])).toEqual([["2027-07-16", 2], ["2027-07-17", 1]]);
    expect(runningLast(rows, "2027-07-16")[2]).toBe(rows[0]);
    expect(localDay("2027-01-01T00:30:00Z")).toBe("2027-01-01");
    expect(formatEventWhen("2027-07-15T18:30:00Z", "2027-07-15T20:00:00Z", false, "en")).toMatch(/19:30.21:00/);
  });

  it("builds a calendar file with escaped text and all-day dates", () => {
    const ics = buildIcs({ id: "e1", title: "Fair, with stalls; food", start: "2026-12-31T00:00:00Z", end: null, allDay: true, url: "https://x/e" });
    expect(ics).toContain("SUMMARY:Fair\\, with stalls\\; food");
    expect(ics).toContain("DTSTART;VALUE=DATE:20261231");
    expect(ics).toContain("DTEND;VALUE=DATE:20270101");
  });

  it("checks member drafts the way the database does", () => {
    const base = { title_en: "Quiz night", title_cy: "", summary_en: "", summary_cy: "", description: "", category: "community" as const, starts: "2027-07-15T19:30", ends: "",
      all_day: false, recurrence: "none" as const, recurrence_until: "", venue_name: "", address: "", community: "", organiser_name: "", organiser_url: "", ticket_url: "",
      is_free: true, price_text: "", accessibility_notes: "", status: "scheduled" as const, status_note: "" };
    expect(draftProblems(base, en.news.form)).toEqual([]);
    expect(draftProblems({ ...base, title_en: "", starts: "" }, en.news.form)).toEqual([en.news.form.needTitle, en.news.form.needStart]);
    expect(draftProblems({ ...base, ends: "2027-07-15T18:00", ticket_url: "http://x" }, en.news.form)).toEqual([en.news.form.endBeforeStart, en.news.form.badUrl]);
  });

  it("shows the team's own notices under the site's name in the reader's language", () => {
    const [enName, cyName] = [en.meta.siteName, cy.meta.siteName];
    expect(sourceName(enName, "cy")).toBe(cyName);
    expect(sourceName(cyName, "en")).toBe(enName);
    expect(sourceName("BBC News", "cy")).toBe("BBC News");
    expect(sourceName(null, "cy")).toBe("");
  });

  it("finds the small copy of a poster beside the full one", () => {
    expect(smallPoster("a/b.jpg")).toBe("a/b-small.jpg");
  });

  it("names publishers and venues safely", () => {
    expect(hostOf("https://www.bbc.co.uk/news/x")).toBe("bbc.co.uk");
    expect(hostOf("nope")).toBe("");
    expect(osmSearchLink("Village Hall")).toContain("Village%20Hall%2C%20Anglesey");
  });
});
