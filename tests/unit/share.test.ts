import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { locales } from "@/lib/i18n";
import drawn from "@/lib/share-pictures.json";
import { SHARE_SIZE, shareFile, sharePages, shareTitle, sharing, type ShareKey } from "@/lib/share";

/** Width and height from a JPEG's start-of-frame marker. */
function jpegSize(file: Buffer) {
  for (let i = 2; i < file.length; i += 2 + file.readUInt16BE(i + 2)) {
    if (file[i + 1] >= 0xc0 && file[i + 1] <= 0xc2) return { width: file.readUInt16BE(i + 7), height: file.readUInt16BE(i + 5) };
  }
}

describe("pictures for shared links", () => {
  const keys = Object.keys(sharePages) as ShareKey[];
  it("are up to date with the page titles and photos (if not, run npm run share-pictures)", () => {
    expect(drawn).toEqual(Object.fromEntries(keys.map((k) => [k, { photo: sharePages[k].photo, en: shareTitle(k, "en"), cy: shareTitle(k, "cy") }])));
  });
  it("exist at the right size, and small enough for WhatsApp", () => {
    for (const key of keys) for (const locale of locales) {
      const file = readFileSync(join(process.cwd(), "public", shareFile(key, locale)));
      expect(jpegSize(file), `${key} ${locale}`).toEqual(SHARE_SIZE);
      expect(file.length, `${key} ${locale}`).toBeLessThan(300_000);
    }
  });
  it("are named by their full address, in the page's language", () => {
    const { openGraph, twitter } = sharing("cy", "travel");
    expect(openGraph?.images).toMatchObject([{ url: expect.stringMatching(/^https?:\/\/.+\/images\/share\/travel-cy\.jpg$/), alt: "Teithio | Helo Môn" }]);
    expect(twitter).toMatchObject({ card: "summary_large_image" });
  });
});
