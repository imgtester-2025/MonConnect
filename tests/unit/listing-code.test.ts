import { describe, expect, it } from "vitest";
import { emailCode } from "@/lib/auth/validation";
import { listingCodeEmail, newCode } from "../../supabase/functions/_shared/listing-code";

describe("listing codes", () => {
  it("makes six digits that the form accepts", () => {
    for (let i = 0; i < 200; i++) expect(newCode()).toMatch(/^\d{6}$/);
    expect(emailCode.parse(" 012 345 ")).toBe("012345");
    expect(emailCode.safeParse("12ab56").success).toBe(false);
  });

  it("puts the code and title in the member's language, with markup made safe", () => {
    const { text, html } = listingCodeEmail("012345", "<b>Table</b> $& chairs", "en");
    expect(text).toContain("“<b>Table</b> $& chairs”");
    expect(text).toContain("012345");
    expect(html).not.toContain("<b>");
    expect(listingCodeEmail("012345", "Bwrdd", "cy").subject).toContain("Helo Môn");
  });
});
