import { describe, expect, it } from "vitest";
import {
  adminGroups,
  adminSections,
  allowedStages,
  confirmationMatches,
  futureIsoOrNull,
  isValidReason,
  settableStatuses,
  visibleGroups,
  visibleSections,
} from "@/lib/admin/access";

import { auditSection, latestChanges, waitingBySection, waitingItems, type AdminCounts } from "@/lib/admin/dashboard";

describe("admin menu", () => {
  it("lists every section once, with the dashboard on its own", () => {
    const grouped = adminGroups.flatMap((g) => [...g.sections]);
    expect(["dashboard", ...grouped].sort()).toEqual([...adminSections].sort());
  });
  it("shows moderators only the groups they can use", () => {
    expect(visibleGroups(["moderator"])).toEqual([{ key: "community", sections: ["messages", "moderation", "reviews", "members"] }]);
    expect(visibleGroups(["member"])).toEqual([]);
  });
  it("adds up what is waiting and leaves out zeros and unknowns", () => {
    const counts = { reports_open: 2, queue_pending: 3, claims_pending: null, radio_waiting: 0, card_partners_waiting: 4, appeals_waiting: 1 } as AdminCounts;
    const items = waitingItems(counts, 1);
    expect(items.map((i) => i.key)).toEqual(["messages", "reports", "queue", "appeals", "partners"]);
    expect(waitingBySection(items)).toEqual({ messages: 1, moderation: 5, bot: 1, pass: 4 });
    expect(waitingItems(null, 0)).toEqual([]);
    expect(waitingItems({ booking_links_waiting: 1 } as AdminCounts, 0)).toEqual([{ key: "bookings", section: "places", anchor: "bookings-attention-heading", count: 1 }]);
  });
  it("files audit entries under the page they came from", () => {
    expect(auditSection("feature_flags")).toBe("settings");
    expect(auditSection("something_new")).toBe("audit");
  });
  it("shows one change per action, keeping the reason", () => {
    const entry = { actor_id: "a", action: "update", entity_type: "launch_state", reason: null, created_at: "2026-12-24T15:00:00Z" };
    const rows = [{ ...entry, id: 3 }, { ...entry, id: 2, reason: "Planned work" }, { ...entry, id: 1, created_at: "2026-12-24T14:00:00Z" }];
    expect(latestChanges(rows).map((r) => r.id)).toEqual([2, 1]);
  });
});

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
