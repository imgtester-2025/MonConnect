import { describe, expect, it } from "vitest";
import {
  availableActions, filtersFromParams, filtersToParams, formatPrice, imageProblem, kindFromParam, listingGroup,
  listingInputSchema, parsePounds, penceToInput, savedQuery,
} from "@/lib/marketplace/model";

const base = {
  kind: "freebay" as const,
  categoryId: "6f1c1e1a-2b9d-4f43-9a2e-0f6f0f9d6a11",
  title: "Pine bookcase",
  description: "Five shelves, a few marks on one side.",
  condition: "good" as const,
  pricePence: null,
  priceType: null,
  localityId: "1d4e8a3b-7c2f-4b8e-9d1a-2a3b4c5d6e7f",
  collectionAvailable: true,
  deliveryAvailable: false,
  businessSeller: false,
};

describe("prices", () => {
  it("parses pounds into whole pence", () => {
    expect(parsePounds("12")).toBe(1200);
    expect(parsePounds("£12.5")).toBe(1250);
    expect(parsePounds("1,250.99")).toBe(125099);
  });
  it("rejects invalid or out-of-range prices", () => {
    for (const bad of ["", "0", "-5", "12.345", "abc", "100000001"]) expect(parsePounds(bad), bad).toBeNull();
  });
  it("round-trips and formats in GBP", () => {
    expect(penceToInput(1200)).toBe("12");
    expect(penceToInput(1250)).toBe("12.50");
    expect(formatPrice(1200, "en")).toBe("£12");
    expect(formatPrice(1250, "cy")).toBe("£12.50");
  });
});

describe("listing input", () => {
  it("accepts a free Freebay listing", () => {
    expect(listingInputSchema.safeParse(base).success).toBe(true);
  });
  it("keeps Freebay free", () => {
    expect(listingInputSchema.safeParse({ ...base, pricePence: 500, priceType: "fixed" }).success).toBe(false);
  });
  it("requires a price for For Sale", () => {
    expect(listingInputSchema.safeParse({ ...base, kind: "for_sale" }).success).toBe(false);
    expect(listingInputSchema.safeParse({ ...base, kind: "for_sale", pricePence: 500, priceType: "offers" }).success).toBe(true);
    expect(listingInputSchema.safeParse({ ...base, kind: "for_sale", pricePence: 500, priceType: "offers", businessSeller: true }).success).toBe(true);
    expect(listingInputSchema.safeParse({ ...base, businessSeller: true }).success).toBe(false);
  });
  it("requires collection or delivery", () => {
    const r = listingInputSchema.safeParse({ ...base, collectionAvailable: false });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].path[0]).toBe("collectionAvailable");
  });
});

describe("seller actions", () => {
  it("offers only actions the database allows", () => {
    expect(availableActions("draft")).toEqual(["edit", "submit", "delete"]);
    expect(availableActions("published")).toContain("handOver");
    expect(availableActions("published", true)).toEqual(["renew", "withdraw"]);
    for (const done of ["sold", "collected", "removed", "rejected", "withdrawn"] as const) {
      expect(availableActions(done), done).toEqual([]);
    }
  });
  it("groups statuses for the dashboard", () => {
    expect(listingGroup("reserved")).toBe("live");
    expect(listingGroup("awaiting_approval")).toBe("pending");
    expect(listingGroup("sold")).toBe("finished");
  });
});

describe("browse filters", () => {
  it("reads only valid values from the URL", () => {
    const f = filtersFromParams(new URLSearchParams("q=chair&condition=shiny&min=10&max=x&sort=price_asc&page=-2"));
    expect(f).toMatchObject({ q: "chair", condition: "", min: "10", max: "", sort: "price_asc", page: 1 });
  });
  it("writes compact URLs and saved searches without the page", () => {
    const f = filtersFromParams(new URLSearchParams("q=table&locality=llangefni&page=3"));
    expect(filtersToParams(f).toString()).toBe("q=table&locality=llangefni&page=3");
    expect(savedQuery(f)).toEqual({ q: "table", locality: "llangefni" });
  });
  it("maps URL kinds", () => {
    expect(kindFromParam("for-sale")).toBe("for_sale");
    expect(kindFromParam("freebay")).toBe("freebay");
    expect(kindFromParam("cars")).toBeNull();
  });
});

describe("photo checks", () => {
  it("allows JPEG, PNG and WebP up to 5 MB", () => {
    expect(imageProblem({ type: "image/jpeg", size: 1_000_000 })).toBeNull();
    expect(imageProblem({ type: "image/gif", size: 1000 })).toBe("type");
    expect(imageProblem({ type: "image/png", size: 6 * 1024 * 1024 })).toBe("size");
  });
});
