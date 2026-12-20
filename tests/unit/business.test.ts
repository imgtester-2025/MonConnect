import { describe, expect, it } from "vitest";
import {
  adminCampaignActions, businessActions, businessInputSchema, campaignActions, creativeFits, creativeProblem, creativeSrc,
  directoryFiltersFromParams, directoryFiltersToParams, entitlementsFromRows, has, ilikeTerm, looksLikeBot, UNLIMITED, visitorToken,
} from "@/lib/business/model";

const uuid = "0b6f8c3e-1d2a-4b5c-9e8f-123456789abc";
const base = {
  name: "Example Plumbing", category_id: uuid, locality_id: uuid, summary: "Boilers and bathrooms across the island.",
  description: "", address_text: "", telephone: "01248 000000", email: "", website: "", is_mainland: false,
  serves_whole_island: true, service_locality_ids: [],
  social_links: { facebook: "", instagram: "https://instagram.com/example", x: "", linkedin: "", tiktok: "", youtube: "" },
};

describe("businessInputSchema", () => {
  it("accepts a valid business and drops empty links", () => {
    const r = businessInputSchema.parse(base);
    expect(r.website).toBeNull();
    expect(r.email).toBeNull();
    expect(r.social_links).toEqual({ instagram: "https://instagram.com/example" });
  });
  it("refuses http links, bad phones and short summaries", () => {
    expect(businessInputSchema.safeParse({ ...base, website: "http://example.com" }).success).toBe(false);
    expect(businessInputSchema.safeParse({ ...base, telephone: "call me" }).success).toBe(false);
    expect(businessInputSchema.safeParse({ ...base, summary: "short" }).success).toBe(false);
    expect(businessInputSchema.safeParse({ ...base, social_links: { ...base.social_links, x: "javascript:alert(1)" } }).success).toBe(false);
  });
});

describe("entitlements", () => {
  it("maps rows and treats null limits as unlimited", () => {
    const ent = entitlementsFromRows([{ feature: "gallery", limit_value: 12 }, { feature: "logo", limit_value: null }, { feature: "nope", limit_value: 1 }]);
    expect(ent).toEqual({ gallery: 12, logo: UNLIMITED });
    expect(has(ent, "logo")).toBe(true);
    expect(has(ent, "offers")).toBe(false);
  });
});

describe("actions", () => {
  it("follows the directory and campaign states", () => {
    expect(businessActions("draft")).toEqual(["submit"]);
    expect(businessActions("suspended")).toEqual([]);
    expect(campaignActions("draft")).toContain("delete");
    expect(campaignActions("rejected")).not.toContain("delete");
    expect(campaignActions("approved")).toEqual([]);
    expect(adminCampaignActions("pending_review")).toEqual(["approve", "reject", "end"]);
    expect(adminCampaignActions("ended")).toEqual([]);
  });
});

describe("creatives", () => {
  const placement = { width: 728, height: 90, mobile_width: 320, mobile_height: 100 };
  it("needs an exact desktop or mobile size", () => {
    expect(creativeFits(placement, 728, 90)).toBe(true);
    expect(creativeFits(placement, 320, 100)).toBe(true);
    expect(creativeFits(placement, 300, 250)).toBe(false);
    expect(creativeFits({ width: 300, height: 250, mobile_width: null, mobile_height: null }, 300, 250)).toBe(true);
  });
  it("checks type and size", () => {
    expect(creativeProblem({ type: "image/gif", size: 10 })).toBe("type");
    expect(creativeProblem({ type: "image/png", size: 2_000_000 })).toBe("size");
    expect(creativeProblem({ type: "image/png", size: 10 })).toBeNull();
  });
  it("serves demo creatives from the site and others from storage", () => {
    expect(creativeSrc("demo:/images/demo-ads/a.png", () => "x")).toBe("/images/demo-ads/a.png");
    expect(creativeSrc("org/a.png", (p) => `https://s/${p}`)).toBe("https://s/org/a.png");
    expect(creativeSrc("demo:/etc/passwd", (p) => `https://s/${p}`)).toBe("https://s/demo:/etc/passwd");
  });
});

describe("directory filters", () => {
  it("round-trips and sanitises", () => {
    const f = directoryFiltersFromParams(new URLSearchParams("q=plumber&category=plumbers&base=mainland&page=2&locality=Bad%20Slug!"));
    expect(f).toEqual({ q: "plumber", category: "plumbers", locality: "adlug", base: "mainland", page: 2 });
    expect(directoryFiltersToParams({ ...f, page: 1 }).toString()).toBe("q=plumber&category=plumbers&locality=adlug&base=mainland");
    expect(directoryFiltersFromParams(new URLSearchParams("base=moon")).base).toBe("");
  });
  it("strips characters that would change a PostgREST filter", () => {
    expect(ilikeTerm("a,b(c)*d%e.f:g")).toBe("a b c d e f g");
  });
});

describe("advert counting", () => {
  it("reuses a valid visitor token", () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    const first = visitorToken(storage, () => "11111111-2222-3333-4444-555555555555");
    expect(visitorToken(storage, () => "other-token-value-123")).toBe(first);
    expect(visitorToken(null, () => "abcdefghijklmnop")).toBe("abcdefghijklmnop");
  });
  it("spots automated visitors", () => {
    expect(looksLikeBot("Mozilla/5.0 (compatible; Googlebot/2.1)", false)).toBe(true);
    expect(looksLikeBot("Mozilla/5.0 (iPhone)", true)).toBe(true);
    expect(looksLikeBot("Mozilla/5.0 (iPhone)", false)).toBe(false);
  });
});
