import { describe, expect, it } from "vitest";
import { cy } from "@/lib/i18n/cy";
import { en } from "@/lib/i18n/en";
import { format, negotiateLocale, switchLocalePath } from "@/lib/i18n";

function keys(obj: object, prefix = ""): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    typeof v === "string" ? [`${prefix}${k}`] : keys(v as object, `${prefix}${k}.`),
  );
}
function placeholders(obj: object): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const walk = (o: object, p: string) => {
    for (const [k, v] of Object.entries(o)) {
      if (typeof v === "string") out[`${p}${k}`] = (v.match(/\{\w+\}/g) ?? []).sort();
      else walk(v as object, `${p}${k}.`);
    }
  };
  walk(obj, "");
  return out;
}

describe("dictionaries", () => {
  it("Welsh defines exactly the English keys", () => {
    expect(keys(cy).sort()).toEqual(keys(en).sort());
  });
  it("no Welsh string is empty", () => {
    const empty = Object.entries(placeholders(cy)).filter(([k]) => !k).length;
    expect(empty).toBe(0);
    for (const k of keys(cy)) {
      const value = k.split(".").reduce<unknown>((o, part) => (o as Record<string, unknown>)[part], cy);
      expect(String(value).trim().length, k).toBeGreaterThan(0);
    }
  });
  it("placeholders match between languages", () => {
    expect(placeholders(cy)).toEqual(placeholders(en));
  });
  it("uses each language's own site name throughout", () => {
    expect(en.meta.siteName).toBe("Hello Anglesey");
    expect(cy.meta.siteName).toBe("Helo Môn");
    expect(JSON.stringify(cy)).not.toContain(en.meta.siteName);
    expect(JSON.stringify(en)).not.toContain(cy.meta.siteName);
    // Earlier names must not come back through new wording.
    expect(JSON.stringify([en, cy])).not.toMatch(/Môn Connect|Cyswllt Môn/);
  });
  it("uses the spec's navigation wording", () => {
    expect(cy.nav.home).toBe("Hafan");
    expect(cy.nav.eatDrink).toBe("Bwyta ac Yfed");
    expect(cy.nav.places).toBe("Llefydd i Ymweld â Nhw");
    expect(cy.nav.freebay).toBe("Am Ddim");
    expect(cy.nav.forSale).toBe("Ar Werth");
    expect(cy.nav.whatsOn).toBe("Beth Sydd Ymlaen");
  });
});

describe("locale helpers", () => {
  it("negotiates Welsh only when preferred", () => {
    expect(negotiateLocale("cy-GB,cy;q=0.9,en;q=0.8")).toBe("cy");
    expect(negotiateLocale("en-GB,en;q=0.9,cy;q=0.8")).toBe("en");
    expect(negotiateLocale("fr-FR,fr;q=0.9")).toBe("en");
    expect(negotiateLocale(undefined)).toBe("en");
  });
  it("switches the locale segment of a path", () => {
    expect(switchLocalePath("/en/travel", "cy")).toBe("/cy/travel");
    expect(switchLocalePath("/cy", "en")).toBe("/en");
    expect(switchLocalePath("/travel", "cy")).toBe("/cy/travel");
  });
  it("keeps the query string and anchor when switching language", () => {
    expect(switchLocalePath("/cy/business/", "en", "slug=prawf")).toBe("/en/business/?slug=prawf");
    expect(switchLocalePath("/en/community/", "cy", "slug=llangefni", "#near")).toBe("/cy/community/?slug=llangefni#near");
    expect(switchLocalePath("/en/local-history/", "cy", "", "#island")).toBe("/cy/local-history/#island");
  });
  it("formats placeholders and leaves unknown ones", () => {
    expect(format("Hello {name} {x}", { name: "Môn" })).toBe("Hello Môn {x}");
  });
});
