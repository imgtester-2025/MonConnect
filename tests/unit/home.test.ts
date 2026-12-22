import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contentPhoto } from "@/lib/content-photos";
import { dayOutIdeas, heroSlides, homeCommunities } from "@/lib/home";
import { visitTypes } from "@/lib/places";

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
  it("links day-out ideas to types Places to Visit can filter by", () => {
    for (const i of dayOutIdeas) expect(visitTypes).toContain(i.type);
  });
  it("has a photo of every community it features", () => {
    for (const c of homeCommunities) expect(c.photo, c.slug).not.toBeNull();
  });
  it("stops the build if a chosen photo is missing", () => {
    expect(() => contentPhoto("nowhere")).toThrow(/nowhere/);
  });
});
