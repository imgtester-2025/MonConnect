import { describe, expect, it } from "vitest";
import { buildSettings } from "../../scripts/site-state.mjs";
import type { LaunchStage } from "@/lib/admin/access";
import { invitationOnly, signUpsOpen } from "@/lib/site-state";

const stages: LaunchStage[] = ["demo", "private_beta", "soft_launch", "public_live"];

describe("site state", () => {
  it("opens sign-up only at soft launch and public live, and never while unknown", () => {
    expect(stages.filter(signUpsOpen)).toEqual(["soft_launch", "public_live"]);
    expect(signUpsOpen(null)).toBe(false);
    expect(stages.filter(invitationOnly)).toEqual(["private_beta"]);
  });
  it("lets search engines in unless they were switched off", () => {
    const build = (enabled: boolean) => buildSettings([{ key: "site.search_engines", enabled }]).NEXT_PUBLIC_SEARCH_ENGINES;
    expect(build(true)).toBe("on");
    expect(build(false)).toBe("off");
    // The deploy that brings the switch in may run before the database has it.
    expect(buildSettings([{ key: "module.puffin_card", enabled: true }]).NEXT_PUBLIC_SEARCH_ENGINES).toBe("on");
  });
  it("refuses to guess when the switches can't be read", () => {
    expect(() => buildSettings([])).toThrow();
    expect(() => buildSettings(null)).toThrow();
  });
  it("keeps the Puffin Card on unless it was switched off", () => {
    expect(buildSettings([{ key: "site.search_engines", enabled: true }]).NEXT_PUBLIC_PUFFIN_CARD).toBe("on");
    expect(buildSettings([{ key: "module.puffin_card", enabled: true }]).NEXT_PUBLIC_PUFFIN_CARD).toBe("on");
    expect(buildSettings([{ key: "module.puffin_card", enabled: false }]).NEXT_PUBLIC_PUFFIN_CARD).toBe("off");
  });
  it("hides the charity section unless it was switched on", () => {
    const build = (enabled: boolean) => buildSettings([{ key: "module.charity", enabled }]).NEXT_PUBLIC_CHARITY;
    expect(build(true)).toBe("on");
    expect(build(false)).toBe("off");
    expect(buildSettings([{ key: "module.puffin_card", enabled: true }]).NEXT_PUBLIC_CHARITY).toBe("off");
  });
  it("keeps The Islander's page off unless it was switched on", () => {
    expect(buildSettings([{ key: "module.islander", enabled: true }]).NEXT_PUBLIC_ISLANDER).toBe("on");
    expect(buildSettings([{ key: "module.charity", enabled: true }]).NEXT_PUBLIC_ISLANDER).toBe("off");
  });
  it("keeps Freebay and For Sale open unless each was switched off", () => {
    const build = (key: string, enabled: boolean) => {
      const b = buildSettings([{ key, enabled }]);
      return [b.NEXT_PUBLIC_FREEBAY, b.NEXT_PUBLIC_FOR_SALE];
    };
    expect(build("module.charity", false)).toEqual(["on", "on"]);
    expect(build("module.freebay", false)).toEqual(["off", "on"]);
    expect(build("module.for_sale", false)).toEqual(["on", "off"]);
  });
  it("passes the saved menu on as one line", () => {
    const flags = [{ key: "module.charity", enabled: false }];
    expect(buildSettings(flags).NEXT_PUBLIC_MENU).toBe("{}");
    const menu = { entries: [{ page: "travel", en: "A\nB" }] };
    expect(buildSettings(flags, menu).NEXT_PUBLIC_MENU).not.toContain("\n");
    expect(JSON.parse(buildSettings(flags, menu).NEXT_PUBLIC_MENU)).toEqual(menu);
  });
  it("shows the Puffin Card as coming soon only while the section is on", () => {
    const build = (shown: boolean, soon: boolean) => buildSettings([
      { key: "module.puffin_coming_soon", enabled: soon }, { key: "module.puffin_card", enabled: shown },
    ]).NEXT_PUBLIC_PUFFIN_CARD;
    expect(build(true, true)).toBe("soon");
    expect(build(true, false)).toBe("on");
    expect(build(false, true)).toBe("off");
  });
});
