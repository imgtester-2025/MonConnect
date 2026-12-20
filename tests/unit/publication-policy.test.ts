import { describe, expect, it } from "vitest";
import { decidePublication, type PolicyConfig, type Submission } from "@/lib/moderation/publication-policy";

const config: PolicyConfig = { globalApproval: false, moduleApproval: {} };
const sub = (over: Partial<Submission> = {}): Submission => ({
  kind: "listing",
  authorStatus: "active",
  categoryRequiresApproval: false,
  categoryProhibited: false,
  quotaExceeded: false,
  flags: [],
  safetyViolations: [],
  ...over,
});

describe("publication policy", () => {
  it("publishes clean submissions when no approval is configured", () => {
    expect(decidePublication(sub(), config)).toEqual({ action: "publish" });
  });
  it("queues members individually set to approval required", () => {
    expect(decidePublication(sub({ authorStatus: "approval_required" }), config)).toEqual({
      action: "queue",
      reasons: ["member_approval_required"],
    });
  });
  it("rejects suspended members even if otherwise clean", () => {
    expect(decidePublication(sub({ authorStatus: "suspended" }), config).action).toBe("reject");
  });
  it("honours global, module and category approval", () => {
    expect(decidePublication(sub(), { ...config, globalApproval: true }).action).toBe("queue");
    expect(decidePublication(sub(), { ...config, moduleApproval: { listing: true } }).action).toBe("queue");
    expect(decidePublication(sub({ kind: "event" }), { ...config, moduleApproval: { listing: true } }).action).toBe("publish");
    expect(decidePublication(sub({ categoryRequiresApproval: true }), config).action).toBe("queue");
  });
  it("trusted members skip routine approval but not flags or safety rules", () => {
    const trusted = sub({ authorStatus: "trusted" });
    expect(decidePublication(trusted, { ...config, globalApproval: true })).toEqual({ action: "publish" });
    expect(decidePublication({ ...trusted, flags: ["duplicate"] }, config)).toEqual({
      action: "queue",
      reasons: ["flag:duplicate"],
    });
    expect(decidePublication({ ...trusted, safetyViolations: ["unsafe_link"] }, config).action).toBe("reject");
  });
  it("sends flagged content to a human instead of rejecting it", () => {
    expect(decidePublication(sub({ flags: ["suspicious_link"] }), config).action).toBe("queue");
  });
  it("rejects prohibited categories and exceeded quotas", () => {
    expect(decidePublication(sub({ categoryProhibited: true }), config).action).toBe("reject");
    expect(decidePublication(sub({ quotaExceeded: true }), config).action).toBe("reject");
  });
});
