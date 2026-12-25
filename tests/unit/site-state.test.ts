import { describe, expect, it } from "vitest";
import { buildSettings } from "../../scripts/site-state.mjs";
import type { LaunchStage } from "@/lib/admin/access";
import { invitationOnly, searchVisible, signUpsOpen } from "@/lib/site-state";

const stages: LaunchStage[] = ["demo", "private_beta", "soft_launch", "public_live"];

describe("site state", () => {
  it("opens sign-up only at soft launch and public live, and never while unknown", () => {
    expect(stages.filter(signUpsOpen)).toEqual(["soft_launch", "public_live"]);
    expect(signUpsOpen(null)).toBe(false);
    expect(stages.filter(invitationOnly)).toEqual(["private_beta"]);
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
  it("shows the Puffin Card as coming soon only while the section is on", () => {
    const build = (shown: boolean, soon: boolean) => buildSettings([{ stage: "demo" }], [
      { key: "module.puffin_coming_soon", enabled: soon }, { key: "module.puffin_card", enabled: shown },
    ]).NEXT_PUBLIC_PUFFIN_CARD;
    expect(build(true, true)).toBe("soon");
    expect(build(true, false)).toBe("on");
    expect(build(false, true)).toBe("off");
  });
});
