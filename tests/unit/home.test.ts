import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contentPhoto } from "@/lib/content-photos";
import { finderPath, heroSlides, homeCommunities, ideasFor, quickLinks } from "@/lib/home";
import { en } from "@/lib/i18n/en";
import { eatTypes, visitTypes } from "@/lib/places";
import { moduleRoutes } from "@/lib/routes";

const file = (src: string) => new URL(`../../public${src}`, import.meta.url).pathname;

describe("homepage", () => {
  it("credits every opening photo, names it in both languages and has its files", () => {
    for (const s of heroSlides) {
      expect(s.place.en && s.place.cy, s.key).toBeTruthy();
      expect(s.credit.author && s.credit.license, s.key).toBeTruthy();
      expect(s.credit.sourceUrl, s.key).toMatch(/^https:\/\/commons\.wikimedia\.org\//);
      for (const part of s.srcSet.split(", ")) expect(existsSync(file(part.split(" ")[0])), part).toBe(true);
    }
  });
  it("points every quick button at a real section, with wording for it", () => {
    for (const q of quickLinks) {
      expect(moduleRoutes.map((m) => m.slug), q.key).toContain(q.slug);
      expect(en.home.quick[q.key].title, q.key).toBeTruthy();
    }
  });
  it("fills every season with four ideas the list pages can filter by", () => {
    for (const season of ["winter", "spring", "summer", "autumn"] as const) {
      const ideas = ideasFor(season);
      expect(new Set(ideas.map((i) => i.type)).size, season).toBe(4);
      for (const i of ideas) {
        expect(i.page === "places" ? visitTypes : eatTypes).toContain(i.type);
        expect(contentPhoto(i.photo).photo.author).toBeTruthy();
      }
    }
  });
  it("turns finder answers into a filtered list page", () => {
    expect(finderPath("/en/", { kind: "visit", what: "beach", where: "trearddur", free: true })).toBe("/en/places/?type=beach&community=trearddur&filter=free_entry");
    expect(finderPath("/cy/", { kind: "on", what: "music", where: "", free: true })).toBe("/cy/whats-on/?category=music&free=1");
    expect(finderPath("/en/", { kind: "eat", what: "", where: "", free: true })).toBe("/en/eat-drink/");
  });
  it("has a photo of every community it features", () => {
    for (const c of homeCommunities) expect(c.photo, c.slug).not.toBeNull();
  });
  it("stops the build if a chosen photo is missing", () => {
    expect(() => contentPhoto("nowhere")).toThrow(/nowhere/);
  });
});
