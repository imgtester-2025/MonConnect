import { describe, expect, it } from "vitest";
import { monthName, typedPence, webAddress } from "@/lib/magazine";

describe("The Islander's page", () => {
  it("names the month the next edition is expected", () => {
    expect(monthName("2027-02-01", "en")).toBe("February 2027");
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
