import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { cy } from "@/lib/i18n/cy";
import { en } from "@/lib/i18n/en";
import { foldWords, hasMore, matchingPages, searchSections, withMore } from "@/lib/search";
import { eatTypes, sportTypes, visitTypes } from "@/lib/places";
import { eventCategories } from "@/lib/events";

const migration = readFileSync("supabase/migrations/20261228005000_site_search.sql", "utf8");
const slugs = (q: string, t = en) => matchingPages(q, t).map((p) => p.slug);

describe("site search", () => {
  it("asks for the groups the database answers with", () => {
    expect(migration).toContain(`'{${searchSections.join(",")}}'`);
  });
  it("has search words for every kind of place and event", () => {
    const missing = [...eatTypes, ...visitTypes, ...sportTypes, ...eventCategories].filter((k) => k !== "other" && !migration.includes(`when '${k}' then`));
    expect(missing).toEqual([]);
  });
  it("points to a page when that is what was asked for", () => {
    expect(slugs("bus times")).toEqual(["travel"]);
    expect(slugs("banc bwyd", cy)).toEqual(["local-help"]);
    expect(slugs("food bank Holyhead")).toEqual(["local-help"]);
    expect(slugs("What's On")).toEqual(["whats-on"]);
    expect(slugs("Beth Sydd", cy)).toEqual(["whats-on"]);
    expect(slugs("Beaumaris Castle")).toEqual([]);
    expect(slugs("busby")).toEqual([]);
    expect(slugs("b")).toEqual([]);
  });
  it("ignores accents, apostrophes and punctuation", () => {
    expect(foldWords("  Tŷ Môn: O'Brien’s ")).toBe("ty mon obriens");
  });
  it("adds more results until there are none left", () => {
    const first = { total: 3, rows: ["a", "b"] };
    expect(hasMore(first)).toBe(true);
    const all = withMore(first, { total: 3, rows: ["c"] });
    expect(all.rows).toEqual(["a", "b", "c"]);
    expect(hasMore(all)).toBe(false);
    expect(hasMore(withMore(first, undefined))).toBe(false);
    expect(hasMore({ total: null, more: true, rows: ["a"] })).toBe(true);
    expect(hasMore(withMore({ total: null, more: true, rows: ["a"] }, undefined))).toBe(false);
  });
});
