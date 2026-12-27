import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { historyPhoto } from "@/lib/content-photos";
import { getDictionary, locales } from "@/lib/i18n";
import { groupResources, languageStory, learnKinds, nameWords, phrases, stepFrom, storyEras, storyMoments, walesStory, type WelshResource } from "@/lib/learn-welsh";

const row = (kind: WelshResource["kind"], name: string): WelshResource => ({
  id: name, kind, cost: "free", name_en: name, name_cy: name, about_en: "", about_cy: "", url: "https://example.org", url_cy: null,
});

describe("Learn Welsh", () => {
  it("groups links in page order and leaves out empty and unasked-for groups", () => {
    const groups = groupResources([row("video", "b"), row("history", "h"), row("class", "a"), row("video", "c")], learnKinds);
    expect(groups.map((g) => [g.kind, g.rows.map((r) => r.id)])).toEqual([["class", ["a"]], ["video", ["b", "c"]]]);
  });
  it("has wording for every phrase, word and story entry, with nothing left over", () => {
    for (const locale of locales) {
      const w = getDictionary(locale).welsh;
      for (const [items, list] of [[w.start.items, phrases], [w.words.items, nameWords], [w.story.language, languageStory], [w.story.wales, walesStory]] as const) {
        expect(Object.keys(items).sort()).toEqual(list.map((x) => x.key).sort());
      }
    }
  });
  it("puts both stories on one timeline in date order, eras included", () => {
    expect(storyMoments).toHaveLength(languageStory.length + walesStory.length);
    expect(storyMoments.map((m) => m.year)).toEqual(storyMoments.map((m) => m.year).sort((a, b) => a - b));
    const eras = storyMoments.map((m) => storyEras.indexOf(m.era));
    expect(eras).toEqual([...eras].sort((a, b) => a - b));
  });
  it("gives every moment a picture, with a caption in both languages", () => {
    const keys = storyMoments.map((m) => m.key).sort();
    for (const key of keys) expect(historyPhoto(key), key).not.toBeNull();
    for (const locale of locales) expect(Object.keys(getDictionary(locale).welsh.story.timeline.pictures).sort()).toEqual(keys);
  });
  it("steps along the timeline and stops at the ends", () => {
    const keys = ["a", "b", "c"];
    expect([stepFrom(keys, "a", 1), stepFrom(keys, "a", -1), stepFrom(keys, "b", 3), stepFrom(keys, "c", -3)]).toEqual(["b", "a", "c", "a"]);
  });
  it("hides the February course programme after February", () => {
    const sql = readFileSync("supabase/migrations/20261227005000_learn_welsh.sql", "utf8");
    expect(sql.split("\n").find((l) => l.includes("Courses starting in February 2027"))).toContain("'2027-02-28'");
  });
});
