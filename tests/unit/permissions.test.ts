import { describe, expect, it } from "vitest";
import { can, type Actor } from "@/lib/auth/permissions";

const actor = (over: Partial<Actor> = {}): Actor => ({
  id: "u1",
  roles: ["member"],
  status: "active",
  emailVerified: true,
  ...over,
});

describe("capabilities", () => {
  it("guests can browse but not publish or message", () => {
    expect(can(null, "content.browse")).toBe(true);
    expect(can(null, "listing.create")).toBe(false);
    expect(can(null, "message.send")).toBe(false);
  });
  it("members can list and message once their email is verified", () => {
    expect(can(actor(), "listing.create")).toBe(true);
    expect(can(actor({ emailVerified: false }), "listing.create")).toBe(false);
    expect(can(actor(), "business.claim")).toBe(false);
  });
  it("suspended and banned members cannot participate", () => {
    for (const status of ["suspended", "banned"] as const) {
      expect(can(actor({ status }), "listing.create")).toBe(false);
      expect(can(actor({ status }), "message.send")).toBe(false);
      expect(can(actor({ status }), "content.browse")).toBe(true);
    }
  });
  it("approval-required members may still submit (their posts are queued)", () => {
    expect(can(actor({ status: "approval_required" }), "listing.create")).toBe(true);
  });
  it("business accounts can claim listings and buy advertising but never moderate", () => {
    const biz = actor({ roles: ["member", "business"] });
    expect(can(biz, "business.claim")).toBe(true);
    expect(can(biz, "advertising.purchase")).toBe(true);
    expect(can(biz, "moderation.review")).toBe(false);
  });
  it("moderators cannot change configuration or launch state", () => {
    const mod = actor({ roles: ["member", "moderator"] });
    expect(can(mod, "moderation.restrictMember")).toBe(true);
    expect(can(mod, "admin.configure")).toBe(false);
    expect(can(mod, "admin.launchState")).toBe(false);
  });
  it("administrators manage roles and launch state", () => {
    expect(can(actor({ roles: ["admin"] }), "admin.launchState")).toBe(true);
    expect(can(actor({ roles: ["admin"] }), "admin.manageRoles")).toBe(true);
  });
});
