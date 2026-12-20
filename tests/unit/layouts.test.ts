import { describe, expect, it } from "vitest";
import { asLayout, groupItems, layoutConfig, pageLayouts, previewLink } from "@/lib/business/layouts";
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
