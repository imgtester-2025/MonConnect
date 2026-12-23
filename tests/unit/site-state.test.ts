import { describe, expect, it } from "vitest";
import { buildSettings } from "../../scripts/site-state.mjs";
import type { LaunchStage } from "@/lib/admin/access";
import { searchVisible, signUpsOpen } from "@/lib/site-state";

const stages: LaunchStage[] = ["demo", "private_beta", "soft_launch", "public_live"];

describe("site state", () => {
  it("opens sign-up only at soft launch and public live, and never while unknown", () => {
    expect(stages.filter(signUpsOpen)).toEqual(["soft_launch", "public_live"]);
    expect(signUpsOpen(null)).toBe(false);
  });
  it("the deploy lets search engines in only at public live, matching the site's own rule", () => {
    for (const stage of stages) {
      expect(buildSettings([{ stage }], []).NEXT_PUBLIC_APP_ENVIRONMENT === "live").toBe(searchVisible(stage));
    }
  });
  it("refuses to guess when the launch state can't be read", () => {
    expect(() => buildSettings([], [])).toThrow();
    expect(() => buildSettings(null, null)).toThrow();
  });
  it("keeps the Puffin Card on unless it was switched off", () => {
    expect(buildSettings([{ stage: "demo" }], []).NEXT_PUBLIC_PUFFIN_CARD).toBe("on");
    expect(buildSettings([{ stage: "demo" }], [{ key: "module.puffin_card", enabled: true }]).NEXT_PUBLIC_PUFFIN_CARD).toBe("on");
    expect(buildSettings([{ stage: "demo" }], [{ key: "module.puffin_card", enabled: false }]).NEXT_PUBLIC_PUFFIN_CARD).toBe("off");
  });
  it("keeps the radio off unless it was switched on", () => {
    expect(buildSettings([{ stage: "demo" }], []).NEXT_PUBLIC_RADIO).toBe("off");
    expect(buildSettings([{ stage: "demo" }], [{ key: "module.puffin_card", enabled: true }]).NEXT_PUBLIC_RADIO).toBe("off");
    expect(buildSettings([{ stage: "demo" }], [{ key: "module.radio", enabled: true }]).NEXT_PUBLIC_RADIO).toBe("on");
  });
});
