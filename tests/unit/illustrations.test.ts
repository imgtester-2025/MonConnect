import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import data from "../../src/lib/content-photos.json";
import { businessTheme, illustration, listingTheme, placeTheme } from "../../src/lib/illustrations";
import { eatTypes, type PlaceType } from "../../src/lib/places";

const eat = (name: string, type: PlaceType = "takeaway", cuisine: string[] = []) => placeTheme({ kind: "eat_drink", type, name, cuisine });

describe("illustrative photos", () => {
  it("has at least one photo for every theme", () => {
    for (const [theme, keys] of Object.entries(data.illustrations)) expect(keys.length, theme).toBeGreaterThan(0);
  });
  it("picks the food a place's cuisine or name says it serves", () => {
    expect(eat("Dolphin Fish Bar")).toBe("fish_chips");
    expect(eat("The Chippy")).toBe("fish_chips");
    expect(eat("Benllech Kebab & Pizza")).toBe("kebab");
    expect(eat("Lotus Garden")).toBe("chinese");
    expect(eat("Sopna Tandoori Restaurant", "restaurant")).toBe("indian");
    expect(eat("Rhosneigr Golf Club", "pub")).toBe("golf");
    expect(eat("Somewhere", "restaurant", ["ice_cream"])).toBe("ice_cream");
    expect(eat("Shipping Office", "pub")).toBe("pub");
  });
  it("covers every kind of food place, and leaves places to visit to their community's photo", () => {
    for (const type of eatTypes) expect(eat("X", type), type).toBeTruthy();
    expect(placeTheme({ kind: "visit", type: "beach", name: "X", cuisine: [] })).toBeNull();
  });
  it("covers every seeded marketplace and business category, and falls back for new ones", () => {
    const sql = readFileSync(new URL("../../supabase/migrations/20261220000590_reference_data.sql", import.meta.url), "utf8");
    const slugs = (module: string) => [...sql.matchAll(new RegExp(`\\('${module}', *'([a-z-]+)'`, "g"))].map((m) => m[1]);
    const items = [...slugs("freebay"), ...slugs("for_sale")];
    const businesses = slugs("businesses");
    expect(items.length + businesses.length).toBeGreaterThan(20);
    for (const s of items) expect(listingTheme(s), s).toBe(`item_${s}`);
    for (const slug of businesses) expect(businessTheme({ slug }), slug).toBe(`business_${slug.replace(/-/g, "_")}`);
    expect(listingTheme("added-later")).toBe("general");
    expect(listingTheme(undefined)).toBe("general");
    expect(businessTheme({ slug: "added-later", layout: "food" })).toBe("restaurant");
    expect(businessTheme(null)).toBe("general");
  });
  it("keeps the same photo for the same thing", () => {
    expect(illustration("cafe", "abc").key).toBe(illustration("cafe", "abc").key);
    expect(new Set(["a", "b", "c", "d", "e", "f"].map((s) => illustration("cafe", s).key)).size).toBeGreaterThan(1);
  });
});
