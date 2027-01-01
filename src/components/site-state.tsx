"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { LaunchStage } from "@/lib/admin/access";
import type { DonationPage } from "@/lib/donations";
import { charityInBuild, islanderInBuild, marketsInBuild, menuInBuild, puffinCardInBuild } from "@/lib/env";
import type { OpenMarkets } from "@/lib/marketplace/open";
import { menuSetting, menuStorageKey, originalMenu, readMenu, saveMenu, type Menu } from "@/lib/menu";
import { parseSocialLinks, type SocialLinks } from "@/lib/social";
import { getSupabase } from "@/lib/supabase/client";

interface SiteState {
  status: "loading" | "ready" | "error";
  stage: LaunchStage | null;
  /** The Puffin Card is open: shown, and not marked as coming soon. */
  puffinCard: boolean;
  /** The Puffin Card is shown, but only as coming soon. */
  puffinSoon: boolean;
  /** The charity pages and promise are shown. */
  charity: boolean;
  /** Whether Freebay and For Sale are open. */
  markets: OpenMarkets;
  /** New accounts wait for a member of staff to approve them. */
  signupApproval: boolean;
  /** New accounts approve themselves with the code emailed at sign-up. */
  signupByEmail: boolean;
  /** The Islander magazine has its page and menu link. */
  islander: boolean;
  localRadio: boolean;
  radio: boolean;
  /** Null until it has loaded, or if it couldn't be. */
  donations: DonationPage | null;
  /** The site's own social pages; an empty address is hidden. */
  socialLinks: SocialLinks;
  /** The main menu, as set in Admin → Menu editor. */
  menu: Menu;
}

/** A menu kept as text: by the build, or on this device. */
function menuFrom(text: string | null | undefined): Menu {
  try {
    return readMenu(JSON.parse(text || "{}"));
  } catch {
    return originalMenu();
  }
}

/** The menu this device last saw, which can be newer than the build. */
function rememberedMenu(): Menu | null {
  try {
    const text = window.localStorage.getItem(menuStorageKey);
    return text === null ? null : menuFrom(text);
  } catch {
    return null;
  }
}

function rememberMenu(menu: Menu) {
  try {
    window.localStorage.setItem(menuStorageKey, JSON.stringify(saveMenu(menu)));
  } catch {
    // Private windows can refuse storage; the menu still shows on this page.
  }
}

// Starts from what the build knew, so the first render matches the static page.
const initial: SiteState = { status: "loading", stage: null, puffinCard: puffinCardInBuild === "on", puffinSoon: puffinCardInBuild === "soon", charity: charityInBuild, islander: islanderInBuild, markets: marketsInBuild, signupApproval: true, signupByEmail: false, localRadio: false, radio: false, donations: null, socialLinks: parseSocialLinks(null), menu: menuFrom(menuInBuild) };
let state = initial;
let started = false;
const listeners = new Set<() => void>();

/** Re-reads the administrator's switches; call it after changing one. */
export async function refreshSiteState(): Promise<void> {
  const supabase = getSupabase();
  if (!supabase) {
    state = { ...state, status: "error" };
  } else {
    const [launch, flags, donations, settings] = await Promise.all([
      supabase.from("launch_state").select("stage").maybeSingle(),
      supabase.from("feature_flags").select("key, enabled").in("key", ["module.puffin_card", "module.puffin_coming_soon", "module.charity", "module.islander", "module.freebay", "module.for_sale", "signups.approval", "signups.email_approval", "module.local_radio", "module.radio"]),
      supabase.rpc("donation_page"),
      supabase.from("site_settings").select("key, value").in("key", ["social.links", menuSetting]),
    ]);
    const setting = (key: string) => settings.data?.find((s) => s.key === key)?.value;
    const flag = (key: string, before: boolean) => flags.data?.find((f) => f.key === key)?.enabled ?? before;
    const shown = flag("module.puffin_card", state.puffinCard || state.puffinSoon);
    const soon = flag("module.puffin_coming_soon", state.puffinSoon);
    state = {
      status: launch.error || !launch.data ? "error" : "ready",
      stage: (launch.data?.stage as LaunchStage | undefined) ?? null,
      puffinCard: shown && !soon,
      puffinSoon: shown && soon,
      charity: flag("module.charity", state.charity),
      islander: flag("module.islander", state.islander),
      markets: { freebay: flag("module.freebay", state.markets.freebay), for_sale: flag("module.for_sale", state.markets.for_sale) },
      signupApproval: flag("signups.approval", state.signupApproval),
      signupByEmail: flag("signups.email_approval", state.signupByEmail),
      localRadio: flag("module.local_radio", state.localRadio),
      radio: flag("module.radio", state.radio),
      donations: (donations.data as DonationPage | null) ?? null,
      socialLinks: settings.error ? state.socialLinks : parseSocialLinks(setting("social.links")),
      menu: settings.error ? state.menu : readMenu(setting(menuSetting)),
    };
    if (!settings.error) rememberMenu(state.menu);
  }
  listeners.forEach((l) => l());
}

export function useSiteState(): SiteState {
  const value = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => initial,
  );
  useEffect(() => {
    if (started) return;
    started = true;
    const menu = rememberedMenu();
    if (menu) {
      state = { ...state, menu };
      listeners.forEach((l) => l());
    }
    void refreshSiteState();
  }, []);
  return value;
}

/** Shows its children only while the Puffin Card is open, `soon` while it is coming soon, and `fallback` while it is off. */
export function PuffinCardOnly({ children, soon = null, fallback = null }: { children: React.ReactNode; soon?: React.ReactNode; fallback?: React.ReactNode }) {
  const { puffinCard, puffinSoon } = useSiteState();
  return <>{puffinCard ? children : puffinSoon ? soon : fallback}</>;
}

/** Shows its children only while the charity section is on, and `fallback` while it is off. */
export function CharityOnly({ children, fallback = null }: { children: React.ReactNode; fallback?: React.ReactNode }) {
  return <>{useSiteState().charity ? children : fallback}</>;
}

/** Shows its children only while the community radio is switched on. */
export function RadioOnly({ children }: { children: React.ReactNode }) {
  return useSiteState().radio ? <>{children}</> : null;
}
