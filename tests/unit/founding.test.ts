import { describe, expect, it } from "vitest";
import { joinState, monthsText, reminderDaysFromInput } from "@/lib/business/founding";
import { isPlanLive, penceFromInput, planPrice, showsSiteAds, yearlySaving } from "@/lib/business/model";
import { getDictionary } from "@/lib/i18n";

describe("tier prices", () => {
  const prices = [
    { id: "a", billing_interval: "month" as const, amount_pence: 1200, active: true },
    { id: "b", billing_interval: "year" as const, amount_pence: null, active: true },
  ];
  it("offers only prices that are set", () => {
    expect(planPrice(prices, "month")?.amount_pence).toBe(1200);
    expect(planPrice(prices, "year")).toBeNull();
    expect(planPrice([{ ...prices[0], active: false }], "month")).toBeNull();
  });
  it("works out what paying yearly saves", () => {
    expect(yearlySaving(1200, 12000)).toBe(2400);
    expect(yearlySaving(500, 9000)).toBe(0);
    expect(yearlySaving(1200, null)).toBe(0);
  });
  it("reads pounds typed by an administrator", () => {
    expect(penceFromInput("12")).toBe(1200);
    expect(penceFromInput("£19.99")).toBe(1999);
    expect(penceFromInput(" ")).toBeNull();
    for (const bad of ["0", "0.50", "1000.01", "12.345", "abc", "-5"]) expect(penceFromInput(bad)).toBeUndefined();
  });
});

describe("a free plan", () => {
  const now = Date.parse("2027-06-30T12:00:00Z");
  const free = { status: "complimentary", source: "manual" };
  it("stops showing as current at its end date, even before it is closed", () => {
    expect(isPlanLive({ ...free, current_period_end: "2027-07-01T00:00:00Z" }, now)).toBe(true);
    expect(isPlanLive({ ...free, current_period_end: "2027-06-30T11:00:00Z" }, now)).toBe(false);
    expect(isPlanLive({ ...free, current_period_end: null }, now)).toBe(true);
    expect(isPlanLive({ ...free, status: "cancelled", current_period_end: null }, now)).toBe(false);
  });
});

describe("founding offer", () => {
  it("says what each business can do", () => {
    expect(joinState({ role: "owner", status: "published", joined: false })).toBe("join");
    expect(joinState({ role: "manager", status: "pending", joined: false })).toBe("join");
    expect(joinState({ role: "owner", status: "draft", joined: false })).toBe("draft");
    expect(joinState({ role: "editor", status: "published", joined: false })).toBe("editor");
    expect(joinState({ role: "owner", status: "suspended", joined: false })).toBe("suspended");
    expect(joinState({ role: "editor", status: "suspended", joined: true })).toBe("joined");
  });
  it("reads reminder days", () => {
    expect(reminderDaysFromInput("7, 30,7")).toEqual([30, 7]);
    for (const bad of ["", "0", "91", "soon", "1,2,3,4,5,6"]) expect(reminderDaysFromInput(bad)).toBeNull();
  });
  it("words one month and several", () => {
    expect(monthsText(getDictionary("en"), 1)).toBe("1 month");
    expect(monthsText(getDictionary("cy"), 6)).toBe("6 mis");
  });
});

describe("header and footer adverts", () => {
  it("stay off account, admin and legal pages", () => {
    expect(showsSiteAds("/en/")).toBe(true);
    expect(showsSiteAds("/cy/travel/")).toBe(true);
    for (const p of ["/en/account/business/", "/en/admin/", "/cy/privacy/", "/en/founding-business/"]) expect(showsSiteAds(p)).toBe(false);
  });
});
