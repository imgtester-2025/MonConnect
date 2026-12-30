import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  asLayout, categoryOptions, factsFor, featureLines, groupItems, itemLists, layoutConfig, listsFor, moveInOrder, pageFacts, pageLayouts, pageOrder, previewLink, registrationHint, type ItemList,
} from "@/lib/business/layouts";
import { getDictionary } from "@/lib/i18n";

describe("business page layouts", () => {
  it("falls back to the general layout for unknown values", () => {
    expect(asLayout("food")).toBe("food");
    expect(asLayout("spaceships")).toBe("general");
    expect(asLayout(null)).toBe("general");
    expect(layoutConfig("food")).toMatchObject({ grouped: true, cta: "call", itemsFirst: true });
    expect(layoutConfig("retail").cards).toBe(true);
    expect(layoutConfig("trades")).toMatchObject({ grouped: false, cta: "enquire" });
  });

  it("groups menu items by section in the owner's order, unsectioned first", () => {
    const items = [
      { id: "1", section: "Mains" }, { id: "2", section: null }, { id: "3", section: "Drinks" },
      { id: "4", section: " Mains " }, { id: "5", section: "" },
    ];
    expect(groupItems(items).map((g) => [g.section, g.items.map((i) => i.id)])).toEqual([
      [null, ["2", "5"]], ["Mains", ["1", "4"]], ["Drinks", ["3"]],
    ]);
  });

  it("builds preview links with encoded parameters", () => {
    expect(previewLink("https://monconnect.example/", "cy", "caffi-bach", "ab12")).toBe("https://monconnect.example/cy/business/?slug=caffi-bach&preview=ab12");
  });

  it("has labels and clearly marked samples for every layout in both languages", () => {
    for (const locale of ["en", "cy"] as const) {
      const l = getDictionary(locale).business.layouts;
      for (const layout of pageLayouts) {
        expect(l[layout].items.length).toBeGreaterThan(0);
        expect(l[layout].cta.length).toBeGreaterThan(0);
        expect(l[layout].samples.length).toBeGreaterThan(0);
      }
    }
    // Sample prices never show a made-up amount.
    const all = pageLayouts.flatMap((x) => getDictionary("en").business.layouts[x].samples as { price?: string }[]);
    for (const s of all) expect(s.price ?? "").not.toMatch(/\d/);
  });
});

describe("tailored business pages", () => {
  const sql = readFileSync(join(__dirname, "../../supabase/migrations/20261230000100_tailored_business_pages.sql"), "utf8");
  const at = (id: string, list: ItemList, section: string | null = null) => ({ id, list, section });

  it("puts the list that suits the trade first, as the database does", () => {
    expect([listsFor("retail")[0], listsFor("trades")[0], listsFor("services")[0], listsFor("packages")[0], listsFor("food")[0]])
      .toEqual(["products", "services", "services", "packages", "menu"]);
    const body = sql.slice(sql.indexOf("function app.main_list"), sql.indexOf("-- Items: which list"));
    const pairs = Object.fromEntries([...body.matchAll(/when '(\w+)' then '(\w+)'/g)].map((m) => [m[1], m[2]]));
    for (const layout of pageLayouts) expect(pairs[layout] ?? "services").toBe(listsFor(layout)[0]);
  });

  it("offers only facts and lists the database accepts, all with wording", () => {
    const words = getDictionary("en").business.tailored;
    for (const layout of pageLayouts) {
      expect(words.types[layout]).toBeTruthy();
    }
    const facts = readFileSync(join(__dirname, "../../supabase/migrations/20261230004000_page_facts_by_category.sql"), "utf8");
    expect([...facts.matchAll(/'(\w+)'/g)].map((m) => m[1])).toEqual([...pageFacts]);
    for (const f of pageFacts) expect(words.facts[f]).toBeTruthy();
    for (const l of itemLists) expect(words.lists[l].add).toBeTruthy();
  });

  it("offers each category its own options, and the page type's when the owner picks another", () => {
    expect(factsFor("trades", "electricians")).toContain("ev_chargers");
    expect(factsFor("trades", "garages")).not.toContain("free_quotes");
    for (const f of ["posts_orders", "commissions", "by_appointment"]) expect(factsFor("retail", "retail")).toContain(f);
    expect(factsFor("retail", "electricians")).toEqual(factsFor("retail"));
    expect(factsFor("trades", "added-later")).toEqual(factsFor("trades"));
    expect([registrationHint("trades", "plumbers"), registrationHint("services", "it-web"), registrationHint("trades")]).toEqual(["plumbers", null, "general"]);
    const seeds = readdirSync(join(__dirname, "../../supabase/migrations")).map((f) => readFileSync(join(__dirname, "../../supabase/migrations", f), "utf8")).join("");
    for (const slug of Object.keys(categoryOptions)) expect(seeds).toMatch(new RegExp(`'(businesses|eat_drink)', '${slug}'`));
  });

  it("keeps showing a list that still has items after the page type changes", () => {
    expect(listsFor("food", [at("1", "rooms")])).toEqual(["menu", "products", "rooms"]);
  });

  it("moves items within their category, and categories within their list", () => {
    const items = [at("a", "products", "Mugs"), at("s", "services"), at("b", "products", "Mugs"), at("c", "products", "Prints"), at("n", "products")];
    expect(pageOrder(items, "retail")).toEqual(["n", "a", "b", "c", "s"]);
    expect(moveInOrder(items, "retail", { id: "b" }, -1)).toEqual(["n", "b", "a", "c", "s"]);
    expect(moveInOrder(items, "retail", { id: "b" }, 1)).toBeNull();
    expect(moveInOrder(items, "retail", { list: "products", section: "Prints" }, -1)).toEqual(["n", "c", "a", "b", "s"]);
    // Items without a category stay first.
    expect(moveInOrder(items, "retail", { list: "products", section: "Mugs" }, -1)).toBeNull();
  });

  it("turns lines into what's included, within the limits", () => {
    expect(featureLines(" Hosting \n\nSupport")).toEqual(["Hosting", "Support"]);
    expect(featureLines(Array(20).fill("x".repeat(150)).join("\n"))).toEqual(Array(12).fill("x".repeat(100)));
  });
});
