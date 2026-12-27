import { existsSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import data from "../../src/lib/content-photos.json";
import { allContentPhotos, communityPhoto, contentPhotoSrcSet, placePhoto } from "../../src/lib/content-photos";

const dir = new URL("../../public/images/content/", import.meta.url).pathname;

describe("content photos", () => {
  const photos = [...allContentPhotos("en"), ...allContentPhotos("en", "illustrations")];
  it("credits every photo with an author, a free licence and its source", () => {
    expect(photos.length).toBeGreaterThan(0);
    for (const p of photos) {
      expect(p.title && p.author, p.key).toBeTruthy();
      expect(p.license, p.key).toMatch(/^(CC BY|CC BY-SA) \d\.\d$|^CC0|^Public domain$/);
      expect(p.licenseUrl, p.key).toMatch(/^https:\/\/creativecommons\.org\//);
      expect(p.sourceUrl, p.key).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
    }
  });
  it("has every file it lists, and no files it doesn't", () => {
    const listed = photos.flatMap((p) => p.widths.map((w) => `${p.key}-${w}.webp`));
    for (const f of listed) expect(existsSync(dir + f), f).toBe(true);
    expect(readdirSync(dir).sort()).toEqual(listed.sort());
  });
  it("points places, communities and stand-ins only at photos that exist, and uses every photo", () => {
    const used = new Set([...Object.values(data.places), ...Object.values(data.communities), ...Object.values(data.explore), ...Object.values(data.history), ...Object.values(data.illustrations).flat()]);
    expect([...used].sort()).toEqual(Object.keys(data.photos).sort());
  });
  it("never passes a stand-in off as a real place, and lists the two apart in the credits", () => {
    const real = [...Object.values(data.places), ...Object.values(data.communities), ...Object.values(data.explore), ...Object.values(data.history)];
    expect(real.filter((k) => k.startsWith("illustration-"))).toEqual([]);
    expect(allContentPhotos("en").some((p) => p.key.startsWith("illustration-"))).toBe(false);
    expect(allContentPhotos("en", "illustrations").every((p) => p.key.startsWith("illustration-"))).toBe(true);
  });
  it("finds a photo by any of a place's references", () => {
    expect(placePhoto({ refs: ["node/1", "cadw/AN001"] })?.key).toBe("beaumaris-castle");
    expect(placePhoto({ refs: ["unknown"] })).toBeNull();
    expect(placePhoto({})).toBeNull();
    expect(communityPhoto("holyhead")?.key).toBe("holyhead");
    expect(communityPhoto(undefined)).toBeNull();
  });
  it("never puts a real photo on a fictional demo place", () => {
    expect(placePhoto({ refs: ["cadw/AN001"], origin: "demo" })).toBeNull();
  });
  it("lists each width for the browser to choose from", () => {
    expect(contentPhotoSrcSet(placePhoto({ refs: ["cadw/AN001"] })!)).toMatch(/-640\.webp 640w, .*-1280\.webp 1280w$/);
  });
});
