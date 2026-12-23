import { describe, expect, it } from "vitest";
import { paidPassOrder, passCheckoutParams, passReturnUrl } from "../../supabase/functions/_shared/pass";

const id = "0b6f8c3e-1d2a-4b5c-9e8f-123456789abc";

describe("pass checkout", () => {
  it("is a one-off payment in pounds with the order in the metadata", () => {
    const p = passCheckoutParams({ id, amount_pence: 2500, name_en: "Drinks", name_cy: "Diodydd" }, "cy", "https://example.org/sub/");
    expect(p.mode).toBe("payment");
    expect(p.line_items[0].price_data).toEqual({ currency: "gbp", unit_amount: 2500, product_data: { name: "Cerdyn Pâl: Diodydd" } });
    expect(p.metadata.pass_order_id).toBe(id);
    expect(p.success_url).toBe(`https://example.org/sub/cy/account/puffin-card/?order=${id}&checkout=success`);
  });
  it("falls back to English for unknown locales", () => {
    expect(passReturnUrl("https://x.test", "fr", id, "cancelled")).toContain("/en/account/puffin-card/");
  });
  it("only treats paid card sessions as card payments", () => {
    expect(paidPassOrder({ mode: "payment", payment_status: "paid", metadata: { pass_order_id: id } })).toBe(id);
    expect(paidPassOrder({ mode: "payment", payment_status: "unpaid", metadata: { pass_order_id: id } })).toBeNull();
    expect(paidPassOrder({ mode: "subscription", payment_status: "paid", metadata: { pass_order_id: id } })).toBeNull();
    expect(paidPassOrder({ mode: "payment", payment_status: "paid", metadata: { pass_order_id: "x" } })).toBeNull();
    expect(paidPassOrder({ mode: "payment", payment_status: "paid", metadata: null })).toBeNull();
  });
});

import { isCardName, isUkPostcode, normalisePostcode, passState, printCsv, verifyUrl } from "@/lib/pass";

describe("pass helpers", () => {
  it("normalises and checks UK postcodes like the database", () => {
    expect(normalisePostcode(" ll777aa ")).toBe("LL77 7AA");
    expect(isUkPostcode("LL65 1AB")).toBe(true);
    expect(isUkPostcode("SW1A1AA")).toBe(true);
    expect(isUkPostcode("12345")).toBe(false);
  });
  it("limits the printed name", () => {
    expect(isCardName("A")).toBe(false);
    expect(isCardName("Ann Jones")).toBe(true);
    expect(isCardName("x".repeat(27))).toBe(false);
  });
  it("works out whether a card can be used today", () => {
    const p = { status: "active", valid_from: "2026-12-21", valid_until: "2027-12-21" };
    expect(passState(p, "2027-12-21")).toBe("active");
    expect(passState(p, "2027-12-22")).toBe("expired");
    expect(passState({ ...p, status: "cancelled" }, "2027-01-01")).toBe("cancelled");
  });
  it("builds a print CSV that spreadsheets can't run as formulas", () => {
    const csv = printCsv([{ card_number: "PC 1234 5678", name_on_card: "=HYPERLINK(\"x\")", design_code: "clifftop", valid_until: "2027-12-21",
      verify_token: "ab", address_line1: "1 High St, Flat 2", address_line2: null, town: "Llangefni", postcode: "LL77 7AA" }], "https://x.test/sub/");
    const line = csv.split("\r\n")[1];
    expect(line).toContain(`"'=HYPERLINK(""x"")"`);
    expect(line).toContain('"1 High St, Flat 2"');
    expect(line).toContain(verifyUrl("https://x.test/sub", "ab"));
    expect(verifyUrl("https://x.test/sub/", "ab", "cy")).toBe("https://x.test/sub/cy/pass/?t=ab");
  });
});

import { canRenew, isResidentPostcode, longDate, poundsToPence, residentFee, scannerUrl, tokenFromQr } from "@/lib/pass";

describe("resident card helpers", () => {
  it("accepts only the listed postcode areas", () => {
    expect(isResidentPostcode("ll777aa", ["LL77"])).toBe(true);
    expect(isResidentPostcode("LL57 1AA", ["LL77"])).toBe(false);
    expect(isResidentPostcode("LL77", ["LL77"])).toBe(false);
  });
  it("adds the plastic fee except without a smartphone", () => {
    const fees = { fee_pence: 200, plastic_fee_pence: 300 };
    expect(residentFee(fees, false, false)).toBe(200);
    expect(residentFee(fees, true, false)).toBe(500);
    expect(residentFee(fees, true, true)).toBe(200);
    expect(residentFee({ fee_pence: 0, plastic_fee_pence: 0 }, true, false)).toBe(0);
  });
  it("reads prices typed in pounds", () => {
    expect([poundsToPence("2.50"), poundsToPence("2"), poundsToPence(""), poundsToPence("abc"), poundsToPence("-1"), poundsToPence("1.999")])
      .toEqual([250, 200, 0, null, null, null]);
  });
  it("writes dates in each language, whatever the browser supports", () => {
    expect(longDate("2027-02-03", "cy")).toBe("3 Chwefror 2027");
    expect(longDate("2027-02-03", "en")).toBe("3 February 2027");
  });
  it("offers renewal only near the end date", () => {
    expect(canRenew("2027-12-31", 30, "2027-12-01")).toBe(true);
    expect(canRenew("2027-12-31", 30, "2027-11-30")).toBe(false);
  });
});

describe("scanner helpers", () => {
  const t = "ab".repeat(16);
  it("reads the card token from a scanned check-page address only", () => {
    expect(tokenFromQr(`https://x.test/sub/cy/pass/?t=${t}`)).toBe(t);
    expect(tokenFromQr(`https://x.test/en/pass/?t=${t.toUpperCase()}`)).toBe(t);
    expect(tokenFromQr(`https://x.test/en/other/?t=${t}`)).toBeNull();
    expect(tokenFromQr("hello")).toBeNull();
    expect(tokenFromQr(`https://x.test/en/pass/?t=nothex`)).toBeNull();
  });
  it("builds the scanner link", () => {
    expect(scannerUrl("https://x.test/sub/", "en", t)).toBe(`https://x.test/sub/en/pass/scan/?s=${t}`);
  });
});
