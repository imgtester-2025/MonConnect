import { describe, expect, it } from "vitest";
import { appleManifest, applePassJson, googleWalletClaims, walletVerifyUrl } from "../../supabase/functions/_shared/wallet";

const pass = {
  id: "8c1e0c2a-1111-4222-8333-944455556666", card_number: "PC 1234 5678", verify_token: "a".repeat(32), name_on_card: "Ann Jones",
  design: "cymraeg", valid_until: "2027-12-21", demo: true, categories_en: "Drinks", categories_cy: "Diodydd",
};

describe("wallet passes", () => {
  it("open the check page in Welsh for the Welsh-first design", () => {
    expect(walletVerifyUrl("https://x.test/sub/", pass.verify_token, "cymraeg")).toBe(`https://x.test/sub/cy/pass/?t=${pass.verify_token}`);
    expect(walletVerifyUrl("https://x.test", pass.verify_token, "clifftop")).toContain("/en/pass/");
  });
  it("Google: one class, one object with a QR code, valid to the card's end date, marked Demo", () => {
    const c = googleWalletClaims(pass, { issuerId: "338800", serviceAccountEmail: "a@b.test", siteUrl: "https://x.test/sub" });
    expect(c).toMatchObject({ aud: "google", typ: "savetowallet", origins: ["https://x.test"] });
    const o = c.payload.genericObjects[0];
    expect(o.id).toMatch(/^338800\.pass_[a-f0-9]{32}$/);
    expect(o.classId).toBe("338800.puffin_pass");
    expect(o.barcode.type).toBe("QR_CODE");
    expect(o.cardTitle.defaultValue.value).toContain("Demo");
    expect(o.validTimeInterval.end.date).toBe("2027-12-21T23:59:59Z");
    expect(JSON.stringify(c)).not.toContain("address");
  });
  it("Apple: pass.json has the identifiers, a QR barcode and an expiry date", () => {
    const j = applePassJson(pass, { passTypeId: "pass.test", teamId: "TEAM", siteUrl: "https://x.test" });
    expect(j).toMatchObject({ formatVersion: 1, passTypeIdentifier: "pass.test", teamIdentifier: "TEAM", serialNumber: pass.id });
    expect(j.barcodes[0].format).toBe("PKBarcodeFormatQR");
    expect(j.expirationDate).toBe("2027-12-21T23:59:59Z");
    expect(j.backgroundColor).toBe("rgb(255, 201, 60)");
  });
  it("Apple: the manifest lists the SHA-1 of each file", async () => {
    const m = await appleManifest({ "pass.json": new TextEncoder().encode("abc") });
    expect(m["pass.json"]).toBe("a9993e364706816aba3e25717850c26c9cd0d89d");
  });
});
