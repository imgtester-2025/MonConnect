import { describe, expect, it } from "vitest";
import { advertSizes, advertState, advertThemes, coverCrop, fitText, standardSpaces, wrapText } from "@/lib/business/advert-maker";

const space = (code: string, width: number, height: number, mobile: [number, number] | null = null, premium = false) =>
  ({ code, width, height, mobile_width: mobile?.[0] ?? null, mobile_height: mobile?.[1] ?? null, premium });
const spaces = [
  space("footer", 728, 90, [320, 50]), space("homepage", 728, 90, [320, 100], true), space("in_content", 300, 250), space("sidebar", 300, 250),
];
const perLetter = (s: string, px = 10) => s.length * px * 0.5;

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

describe("advert maker", () => {
  it("makes each size once, and never for separately booked spaces", () => {
    expect(standardSpaces(spaces).map((s) => s.code)).toEqual(["footer", "in_content", "sidebar"]);
    expect(advertSizes(spaces, "")).toEqual([{ width: 728, height: 90 }, { width: 320, height: 50 }, { width: 300, height: 250 }]);
    expect(advertSizes(spaces, "sidebar")).toEqual([{ width: 300, height: 250 }]);
    expect(advertSizes(spaces, "homepage")).toEqual([]);
  });

  it("wraps and shrinks words to fit, and cuts only as a last resort", () => {
    expect(wrapText("fresh bread every day", 60, perLetter)).toEqual(["fresh bread", "every day"]);
    expect(wrapText("Llanfairpwllgwyngyll", 40, perLetter)).toBeNull();
    const fitted = fitText("fresh bread every day", { width: 100, height: 60 }, 40, 8, perLetter);
    expect(fitted.lines.join(" ")).toBe("fresh bread every day");
    expect(fitted.lines.length * fitted.px * 1.15).toBeLessThanOrEqual(60);
    const cut = fitText("a very long line that can't possibly fit", { width: 50, height: 10 }, 20, 10, perLetter);
    expect(cut.lines).toHaveLength(1);
    expect(cut.lines[0].endsWith("…")).toBe(true);
  });

  it("crops photos from the middle without stretching", () => {
    expect(coverCrop({ width: 400, height: 200 }, { width: 100, height: 100 })).toEqual({ x: 100, y: 0, width: 200, height: 200 });
  });

  it("keeps the words readable on every colour", () => {
    for (const t of Object.values(advertThemes)) {
      for (const colour of [t.text, t.accent]) {
        const [a, b] = [luminance(colour), luminance(t.background)].sort((x, y) => y - x);
        expect((a + 0.05) / (b + 0.05)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("says what an advert is really doing", () => {
    const at = (status: string, more = {}) => advertState({ status, ready_at: null, waiting_since: null, starts_at: "2026-12-01T00:00:00Z", ...more }, Date.parse("2026-12-23T00:00:00Z"));
    expect(at("approved")).toBe("running");
    expect(at("approved", { waiting_since: "2026-12-22T00:00:00Z" })).toBe("waiting");
    expect(at("approved", { starts_at: "2027-01-01T00:00:00Z" })).toBe("scheduled");
    expect(at("draft", { ready_at: "2026-12-22T00:00:00Z" })).toBe("ready");
    expect(at("draft")).toBe("draft");
  });
});
