import { describe, expect, it } from "vitest";
import { parseSocialLinks, socialAddress } from "@/lib/social";

describe("social links", () => {
  it("accepts a page on the right network and tidies it", () => {
    expect(socialAddress("facebook", " https://www.facebook.com/example ")).toBe("https://www.facebook.com/example");
    expect(socialAddress("tiktok", "tiktok.com/@example")).toBe("https://tiktok.com/@example");
    expect(socialAddress("youtube", "http://www.YouTube.com/@example")).toBe("https://www.youtube.com/@example");
    expect(socialAddress("x", "twitter.com/example")).toBe("https://twitter.com/example");
    expect(socialAddress("instagram", "  ")).toBe("");
  });
  it("refuses other sites, home pages and unsafe addresses", () => {
    for (const bad of ["https://facebook.com.example/a", "https://notfacebook.com/a", "https://www.instagram.com/a", "https://www.facebook.com/",
      "javascript:alert(1)", "https://facebook.com@example.org/a", "@example", "not a link"]) {
      expect(socialAddress("facebook", bad), bad).toBeNull();
    }
  });
  it("hides anything missing or wrong in the stored setting", () => {
    expect(Object.values(parseSocialLinks(null)).every((v) => v === "")).toBe(true);
    const links = parseSocialLinks({ facebook: "https://www.facebook.com/example", tiktok: "https://example.org/a", youtube: 5 });
    expect(links).toEqual({ facebook: "https://www.facebook.com/example", instagram: "", x: "", linkedin: "", tiktok: "", youtube: "" });
  });
});
