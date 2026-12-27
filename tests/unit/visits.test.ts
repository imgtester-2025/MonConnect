import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { visibleGroups, visibleSections } from "@/lib/admin/access";
import { getDictionary } from "@/lib/i18n";
import { asksNotToBeCounted, carriesOn, chartTop, countryName, handedOver, handoverHash, visitPage, visitPageLabel, visitSource } from "@/lib/visits";

const from = (referrer: string, search = "", userAgent = "Mozilla/5.0", standalone = false) => visitSource({ referrer, search, userAgent, standalone });

describe("visitor statistics", () => {
  it("shows the page to the main administrator only", () => {
    expect(visibleSections(["admin"], true)).toContain("visitors");
    expect(visibleSections(["admin"])).not.toContain("visitors");
    expect(visibleSections(["moderator"], true)).not.toContain("visitors");
    expect(visibleGroups(["admin"]).flatMap((g) => g.sections)).not.toContain("visitors");
  });
  it("keeps only the section of the page, and never counts the admin centre", () => {
    expect(visitPage("/en/")).toEqual({ page: "home", language: "en" });
    expect(visitPage("/cy/jobs/post/")).toEqual({ page: "jobs", language: "cy" });
    expect(visitPage("/en/admin/visitors/")).toBeNull();
    expect(visitPage("/")).toBeNull();
  });
  it("has a name for every page on the site", () => {
    const t = getDictionary("en");
    const sections = readdirSync(join(__dirname, "../../src/app/[locale]"), { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== "admin").map((d) => d.name);
    expect(sections.filter((s) => visitPageLabel(t, s) === t.visitors.pages.other)).toEqual([]);
    expect(visitPageLabel(t, "made-up")).toBe(t.visitors.pages.other);
  });
  it("sorts where visits came from into kinds", () => {
    expect(from("")).toBe("direct");
    expect(from("https://l.facebook.com/")).toBe("facebook");
    expect(from("", "?fbclid=abc")).toBe("facebook");
    expect(from("", "", "Mozilla/5.0 (iPhone) [FBAN/FBIOS;FBAV/1]")).toBe("facebook");
    expect(from("https://l.instagram.com/", "?fbclid=abc")).toBe("instagram");
    expect(from("https://www.google.co.uk/")).toBe("google");
    expect(from("https://www.bing.com/")).toBe("search");
    expect(from("https://t.co/x")).toBe("social");
    expect(from("https://notfacebook.com/")).toBe("site");
    expect(from("https://l.facebook.com/", "", "Mozilla/5.0", true)).toBe("app");
  });
  it("carries the source over from the bare address", () => {
    expect(handedOver(handoverHash("facebook"))).toBe("facebook");
    expect(handedOver("#from=elsewhere")).toBeNull();
    expect(handedOver("#counting")).toBeNull();
  });
  it("doesn't start a second visit on a reload or a link within the site", () => {
    expect(carriesOn("reload", "", "helloanglesey.co.uk")).toBe(true);
    expect(carriesOn("navigate", "https://helloanglesey.co.uk/en/", "helloanglesey.co.uk")).toBe(true);
    expect(carriesOn("navigate", "https://l.facebook.com/", "helloanglesey.co.uk")).toBe(false);
    expect(carriesOn("navigate", "", "helloanglesey.co.uk")).toBe(false);
  });
  it("respects a wish not to be counted", () => {
    expect(asksNotToBeCounted({}, null)).toBe(false);
    expect(asksNotToBeCounted({}, "1")).toBe(true);
    expect(asksNotToBeCounted({ doNotTrack: "1" }, null)).toBe(true);
    expect(asksNotToBeCounted({ globalPrivacyControl: true }, null)).toBe(true);
  });
  it("names countries, and says when one isn't known", () => {
    expect(countryName("GB", "en", "Unknown")).toBe("United Kingdom");
    expect(countryName("IE", "en", "Unknown")).toBe("Ireland");
    expect(countryName("unknown", "cy", "Anhysbys")).toBe("Anhysbys");
  });
  it("tops the chart at a whole, even number", () => {
    expect([0, 3, 5, 11, 41, 100, 950].map((n) => chartTop([n]))).toEqual([4, 4, 6, 20, 60, 100, 1000]);
  });
});
