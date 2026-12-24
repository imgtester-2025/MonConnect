import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import { cy } from "@/lib/i18n/cy";
import { en } from "@/lib/i18n/en";
import {
  INSTALL_MIN_VIEWS,
  INSTALL_SNOOZE_DAYS,
  isIos,
  isIosSafari,
  promptSuppressedOn,
  shouldOfferInstall,
  steps,
} from "@/lib/install";

const DAY = 24 * 60 * 60 * 1000;
const iphoneSafari =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
const iphoneChrome =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1";
const macSafari =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15";

describe("app manifest", () => {
  const m = manifest();
  it("has the PNG icons browsers need to offer installation", () => {
    const sizes = (m.icons ?? []).filter((i) => i.type === "image/png").map((i) => `${i.sizes}:${i.purpose}`);
    expect(sizes).toEqual(expect.arrayContaining(["192x192:any", "512x512:any", "512x512:maskable"]));
  });
  it("opens full screen from the site's own folder", () => {
    expect(m.display).toBe("standalone");
    expect(m.start_url).toBe(m.scope);
    expect(String(m.start_url).endsWith("/")).toBe(true);
    for (const icon of m.icons ?? []) expect(icon.src.startsWith(String(m.scope))).toBe(true);
  });
});

describe("install prompt rules", () => {
  it("waits for a few page views", () => {
    expect(shouldOfferInstall({ views: 1, dismissedAt: null, now: 0 })).toBe(false);
    expect(shouldOfferInstall({ views: INSTALL_MIN_VIEWS, dismissedAt: null, now: 0 })).toBe(true);
  });
  it("stays away after Not now until the snooze ends", () => {
    const now = 100 * DAY;
    expect(shouldOfferInstall({ views: 10, dismissedAt: now - 2 * DAY, now })).toBe(false);
    expect(shouldOfferInstall({ views: 10, dismissedAt: now - (INSTALL_SNOOZE_DAYS + 1) * DAY, now })).toBe(true);
  });
  it("never shows on account, admin, scanner or the app page", () => {
    for (const p of ["/en/account/", "/cy/admin/pass/", "/en/pass/scan/", "/en/app/", "/cy/defibrillators/", "/crm/MonConnect/en/account/puffin-card/"]) {
      expect(promptSuppressedOn(p), p).toBe(true);
    }
    expect(promptSuppressedOn("/en/travel/")).toBe(false);
    expect(promptSuppressedOn("/en/puffin-card/")).toBe(false);
  });
  it("recognises Safari on iPhone and iPad, not other iOS browsers", () => {
    expect(isIosSafari(iphoneSafari)).toBe(true);
    expect(isIosSafari(iphoneChrome)).toBe(false);
    expect(isIos(macSafari, 0)).toBe(false);
    expect(isIos(macSafari, 5)).toBe(true);
  });
  it("splits steps in both languages into the same number of steps", () => {
    for (const k of ["iphoneSteps", "androidSteps", "desktopSteps"] as const) {
      expect(steps(cy.app.page[k]).length, k).toBe(steps(en.app.page[k]).length);
    }
  });
});
