import { describe, expect, it } from "vitest";
import { interestLinks, parseInterest, randomToken, sha256Hex, verificationEmail } from "../../supabase/functions/_shared/interest";

const valid = {
  email: " Person@Example.TEST ",
  locality: "llangefni",
  topics: ["travel", "freebay", "travel", "hacking"],
  interestType: "resident",
  locale: "cy",
  acceptPrivacy: true,
  consentVersion: "2026-12-draft",
};

describe("interest registration input", () => {
  it("normalises a valid submission", () => {
    const r = parseInterest(valid);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.email).toBe("person@example.test");
      expect(r.value.topics).toEqual(["travel", "freebay"]);
      expect(r.value.locale).toBe("cy");
      expect(r.value.marketingConsent).toBe(false);
    }
  });
  it("requires privacy acceptance, a valid email and type", () => {
    expect(parseInterest({ ...valid, acceptPrivacy: false })).toEqual({ ok: false, error: "privacy_not_accepted" });
    expect(parseInterest({ ...valid, email: "nope" })).toEqual({ ok: false, error: "invalid_email" });
    expect(parseInterest({ ...valid, interestType: "admin" })).toEqual({ ok: false, error: "invalid_interest_type" });
    expect(parseInterest({ ...valid, locality: "<script>" })).toEqual({ ok: false, error: "invalid_locality" });
  });
  it("rejects bots that fill the honeypot", () => {
    expect(parseInterest({ ...valid, website: "http://spam" })).toEqual({ ok: false, error: "rejected" });
  });
});

describe("tokens and email", () => {
  it("creates long random tokens and hashes them like the database", async () => {
    const t = randomToken();
    expect(t).toMatch(/^[0-9a-f]{64}$/);
    expect(randomToken()).not.toBe(t);
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
  it("builds locale-specific links and escapes the email body", () => {
    const links = interestLinks("https://demo.example.co.uk/", "cy", "v".repeat(64), "u".repeat(64));
    expect(links.verify).toBe(`https://demo.example.co.uk/cy/register-interest/verify/?token=${"v".repeat(64)}`);
    const mail = verificationEmail("cy", { verify: 'https://x.test/?a="b"', manage: links.manage });
    expect(mail.subject).toContain("Cadarnhewch");
    expect(mail.text).toContain("Helo Môn");
    expect(mail.text).not.toContain("Hello Anglesey");
    expect(mail.html).toContain("&quot;b&quot;");
    expect(mail.text).toContain(links.manage);
  });
});
