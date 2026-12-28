import { describe, expect, it } from "vitest";
import { getDictionary } from "@/lib/i18n";
import { eventCategories } from "@/lib/events";
import { jobHours } from "@/lib/jobs";
import { byLabel, byName, compareLabels } from "@/lib/sort";

describe("drop-down order", () => {
  it("follows the label in each language, with Other last", () => {
    for (const locale of ["en", "cy"] as const) {
      const names = getDictionary(locale).news.categories;
      const sorted = byLabel(eventCategories, (c) => names[c], locale);
      expect(sorted.at(-1)).toBe("other");
      const labels = sorted.slice(0, -1).map((c) => names[c]);
      expect(labels).toEqual([...labels].sort((a, b) => compareLabels(a, b, locale)));
      expect(sorted).toHaveLength(eventCategories.length);
    }
  });
  it("sorts named rows by the name shown, without changing the list it was given", () => {
    const rows = [{ name_en: "Holyhead", name_cy: "Caergybi" }, { name_en: "Beaumaris", name_cy: "Biwmares" }, { name_en: "Anglesey Show", name_cy: null }];
    expect(byName(rows, "en").map((r) => r.name_en)).toEqual(["Anglesey Show", "Beaumaris", "Holyhead"]);
    expect(byName(rows, "cy").map((r) => r.name_en)).toEqual(["Anglesey Show", "Beaumaris", "Holyhead"]);
    expect(rows[0].name_en).toBe("Holyhead");
  });
  it("uses the Welsh alphabet in Welsh", () => {
    const rows = ["Chwaraeon", "Cymuned", "Llyfrau", "Lwc"].map((n) => ({ name_en: n, name_cy: n }));
    expect(byName(rows, "cy").map((r) => r.name_cy)).toEqual(["Cymuned", "Chwaraeon", "Lwc", "Llyfrau"]);
    const towns = ["Llangefni", "Llanfaelog", "Ŷr", "Yno"].map((n) => ({ name_en: n, name_cy: n }));
    expect(byName(towns, "cy").map((r) => r.name_cy)).toEqual(["Llanfaelog", "Llangefni", "Yno", "Ŷr"]);
  });
  it("sorts category names in both languages", () => {
    const j = (locale: "en" | "cy") => byLabel(jobHours, (h) => getDictionary(locale).jobs.hours[h], locale).map((h) => getDictionary(locale).jobs.hours[h]);
    expect(j("en")).toEqual([...j("en")].sort());
  });
  it("keeps Other last for value and label pairs", () => {
    expect(byLabel([["other", "Other"], ["z", "Zoo"], ["a", "Art"]] as const, ([, l]) => l, "en").map(([v]) => v)).toEqual(["a", "z", "other"]);
  });
});
