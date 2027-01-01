import { describe, expect, it } from "vitest";
import { getDictionary } from "@/lib/i18n";
import { changedWords, isEmail, monthName, typedPence, webAddress, wordsFor } from "@/lib/magazine";

describe("The Islander's page", () => {
  it("names the month the next edition is expected", () => {
    expect(monthName("2027-02-01", "en")).toBe("February 2027");
  });
  it("uses an administrator's words, and goes back to the site's own when a box is emptied", () => {
    const t = getDictionary("en");
    const words = wordsFor(t, "en", { en: { buyTitle: "Find a copy", past: 5 }, cy: { buyTitle: "Dod o hyd i gopi" } });
    expect([words.buyTitle, words.past]).toEqual(["Find a copy", "Past edition"]);
    expect(words.independent).not.toContain("{");
    expect(changedWords(t, "en", words)).toEqual({ buyTitle: "Find a copy" });
    expect(changedWords(t, "en", { ...words, buyTitle: " " })).toEqual({});
  });
  it("checks an email address", () => {
    expect(["a@example.org", "a@b", "a b@example.org", "a@example.org?cc=b"].map(isEmail)).toEqual([true, false, false, false]);
  });
  it("reads a typed price", () => {
    expect(["5", "£5.50", "", "five", "5.555"].map(typedPence)).toEqual([500, 550, null, undefined, undefined]);
  });
  it("tidies web addresses and refuses anything else", () => {
    expect(webAddress("example.org/shop")).toBe("https://example.org/shop");
    expect(webAddress("")).toBe("");
    expect(webAddress("javascript:alert(1)")).toBeNull();
    expect(webAddress("not an address")).toBeNull();
  });
});
