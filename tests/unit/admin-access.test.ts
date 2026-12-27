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

import { findEntries, findMatches } from "@/lib/admin/find";
import { adminTools, hasTools, openingTool, type ToolSection } from "@/lib/admin/tools";
import { cy } from "@/lib/i18n/cy";
import { en } from "@/lib/i18n/en";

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
    const counts = { signups_waiting: 2, reports_open: 2, queue_pending: 3, claims_pending: null, radio_waiting: 0, card_partners_waiting: 4, appeals_waiting: 1 } as AdminCounts;
    const items = waitingItems(counts, 1);
    expect(items.map((i) => i.key)).toEqual(["messages", "signups", "reports", "queue", "appeals", "partners"]);
    expect(waitingBySection(items)).toEqual({ messages: 1, members: 2, moderation: 5, bot: 1, pass: 4 });
    expect(waitingItems(null, 0)).toEqual([]);
    expect(waitingItems({ booking_links_waiting: 1 } as AdminCounts, 0)).toEqual([{ key: "bookings", section: "places", tool: "bookings", count: 1 }]);
  });
  it("sends every waiting item to a part that exists on its page", () => {
    const all = new Proxy({}, { get: () => 1 }) as AdminCounts;
    for (const { key, section, tool } of waitingItems(all, 1)) {
      if (hasTools(section)) expect(adminTools[section] as readonly string[], key).toContain(tool);
      else expect(tool, key).toBeUndefined();
    }
  });
  it("opens the part in the address, then the part with something waiting, then the first", () => {
    const waiting = [{ section: "commercial", tool: "adverts" }] as const;
    expect(openingTool("commercial", "#prices", waiting)).toBe("prices");
    expect(openingTool("commercial", "#nothing-here", waiting)).toBe("adverts");
    expect(openingTool("places", "", waiting)).toBe("list");
  });
  it("names every part in both languages", () => {
    for (const t of [en, cy]) for (const [section, tools] of Object.entries(adminTools)) {
      expect(Object.keys(t.admin.tools[section as ToolSection])).toEqual([...tools]);
    }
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

describe("admin search", () => {
  const admin = findEntries(en, ["admin"], true);
  const first = (query: string, entries = admin) => {
    const m = findMatches(entries, query)[0];
    return m && (m.tool ? `${m.section}#${m.tool}` : m.section);
  };
  it("finds parts of pages by name and by everyday words", () => {
    expect(first("ferry")).toBe("travel#ferries");
    expect(first("google")).toBe("settings#switches");
    expect(first("webcam")).toBe("travel#links");
    expect(first("prices")).toBe("commercial#prices");
    expect(first("zzz")).toBeUndefined();
  });
  it("ignores accents in Welsh", () => {
    expect(first("themau", findEntries(cy, ["admin"], true))).toBe("themes");
  });
  it("lists only the pages a person can open", () => {
    expect(new Set(findEntries(en, ["moderator"], false).map((e) => e.section))).toEqual(new Set(visibleSections(["moderator"])));
    expect(findEntries(en, ["admin"], false).some((e) => e.section === "visitors")).toBe(false);
    expect(findMatches(admin, " ").every((e) => !e.tool)).toBe(true);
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
