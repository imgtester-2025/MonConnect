import { describe, expect, it } from "vitest";
import { fitWithin } from "@/lib/images";
import { operatorComplete, parseOperator } from "@/lib/operator";
import { redirectHtaccess } from "../../scripts/redirect.mjs";

describe("operator details", () => {
  it("reads only the known text fields", () => {
    expect(parseOperator({ name: " Example Ltd ", email: 5, extra: "x" })).toEqual({ name: "Example Ltd", company_number: "", address: "", email: "", ico_number: "" });
    expect(parseOperator(null).name).toBe("");
  });
  it("needs a name, address and email", () => {
    const o = parseOperator({ name: "Example Ltd", address: "1 High Street", email: "a@example.org" });
    expect(operatorComplete(o)).toBe(true);
    expect(operatorComplete({ ...o, address: "" })).toBe(false);
    expect(operatorComplete({ ...o, email: "nope" })).toBe(false);
  });
});

describe("fitWithin", () => {
  it("shrinks large photos and leaves small ones alone", () => {
    expect(fitWithin(4000, 3000, 2000)).toEqual({ width: 2000, height: 1500 });
    expect(fitWithin(800, 600, 2000)).toEqual({ width: 800, height: 600 });
  });
});

describe("redirectHtaccess", () => {
  it("keeps the page when moving to the new address", () => {
    expect(redirectHtaccess("https://example.wales/")).toContain("RewriteRule ^(.*)$ https://example.wales/$1 [R=301,L]");
    expect(() => redirectHtaccess("http://example.wales")).toThrow();
  });
});
