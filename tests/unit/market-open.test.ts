import { describe, expect, it } from "vitest";
import { quickLinks, quickStandIns } from "@/lib/home";
import { cy } from "@/lib/i18n/cy";
import { en } from "@/lib/i18n/en";
import { marketState, pageOpen, shareOut, type OpenMarkets } from "@/lib/marketplace/open";

const all: OpenMarkets[] = [true, false].flatMap((freebay) => [true, false].map((for_sale) => ({ freebay, for_sale })));

describe("Freebay and For Sale switches", () => {
  it("names only what is open, in both languages", () => {
    for (const open of all) {
      for (const t of [en, cy]) {
        for (const [key, text] of Object.entries(t.market.site[marketState(open)])) {
          if (key === "hero" || key === "life") continue;
          // With nothing open the title is about shops, and the rest mentions neither.
          expect(text.includes(t.market.kinds.freebay), `${marketState(open)} ${key}`).toBe(open.freebay);
          expect(text.includes(t.market.kinds.for_sale), `${marketState(open)} ${key}`).toBe(open.for_sale);
        }
      }
    }
  });
  it("closes only the pages that belong to a closed section", () => {
    expect(all.map((o) => ["freebay", "for-sale", "account/listings/edit", "businesses"].filter((s) => pageOpen(s, o)).length)).toEqual([4, 3, 3, 1]);
  });
  it("always has something to put in Freebay's place on the front page", () => {
    for (const open of all) expect([...quickLinks, ...quickStandIns].some((l) => l.key !== "freebay" && pageOpen(l.slug, open))).toBe(true);
    expect(pageOpen(quickStandIns.at(-1)!.slug, { freebay: false, for_sale: false })).toBe(true);
  });
  it("shares the places between listings and products", () => {
    expect(shareOut(["a", "b", "c", "d"], [1, 2, 3, 4], 6)).toEqual(["a", 1, "b", 2, "c", 3]);
    expect(shareOut(["a"], [1, 2, 3, 4, 5, 6], 6)).toEqual(["a", 1, 2, 3, 4, 5]);
    expect(shareOut(["a", "b", "c", "d", "e", "f"], [1], 6)).toEqual(["a", 1, "b", "c", "d", "e"]);
    expect(shareOut([], [], 6)).toEqual([]);
  });
});
