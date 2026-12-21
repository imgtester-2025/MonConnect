import { describe, expect, it } from "vitest";
import {
  allowedStages,
  confirmationMatches,
  futureIsoOrNull,
  isValidReason,
  settableStatuses,
  visibleSections,
} from "@/lib/admin/access";

describe("admin access helpers", () => {
  it("moderators see moderation tools but not settings, launch or audit", () => {
    expect(visibleSections(["member", "moderator"])).toEqual(["dashboard", "members", "moderation", "reviews", "messages"]);
    expect(visibleSections(["member", "admin"])).toContain("launch");
    expect(visibleSections(["member", "moderator"])).not.toContain("interest");
    expect(visibleSections(["member", "business"])).toEqual([]);
  });
  it("only administrators can set trusted or banned", () => {
    expect(settableStatuses(["moderator"])).not.toContain("banned");
    expect(settableStatuses(["moderator"])).not.toContain("trusted");
    expect(settableStatuses(["admin"])).toContain("banned");
  });
  it("demo databases only allow the demo stage", () => {
    expect(allowedStages("demo")).toEqual(["demo"]);
    expect(allowedStages("live")).toEqual(["private_beta", "soft_launch", "public_live"]);
  });
  it("requires the exact stage name to confirm", () => {
    expect(confirmationMatches("soft_launch", "soft_launch")).toBe(true);
    expect(confirmationMatches(" soft_launch ", "soft_launch")).toBe(true);
    expect(confirmationMatches("Soft launch", "soft_launch")).toBe(false);
  });
  it("requires a meaningful reason", () => {
    expect(isValidReason("  ")).toBe(false);
    expect(isValidReason("spam")).toBe(true);
  });
  it("only accepts expiry dates in the future", () => {
    const now = new Date("2026-12-20T12:00:00Z");
    expect(futureIsoOrNull("", now)).toBeNull();
    expect(futureIsoOrNull("2026-12-19T12:00", now)).toBeNull();
    expect(futureIsoOrNull("2026-12-27T12:00", now)).toMatch(/^2026-12-27/);
  });
});
