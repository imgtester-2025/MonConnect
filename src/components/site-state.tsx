"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { LaunchStage } from "@/lib/admin/access";
import type { DonationPage } from "@/lib/donations";
import { charityInBuild, islanderInBuild, marketsInBuild, puffinCardInBuild } from "@/lib/env";
import type { OpenMarkets } from "@/lib/marketplace/open";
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
}

// Starts from what the build knew, so the first render matches the static page.
const initial: SiteState = { status: "loading", stage: null, puffinCard: puffinCardInBuild === "on", puffinSoon: puffinCardInBuild === "soon", charity: charityInBuild, islander: islanderInBuild, markets: marketsInBuild, signupApproval: true, signupByEmail: false, localRadio: false, radio: false, donations: null, socialLinks: parseSocialLinks(null) };
let state = initial;
let started = false;
const listeners = new Set<() => void>();

/** Re-reads the administrator's switches; call it after changing one. */
export async function refreshSiteState(): Promise<void> {
  const supabase = getSupabase();
  if (!supabase) {
    state = { ...state, status: "error" };
  } else {
    const [launch, flags, donations, social] = await Promise.all([
      supabase.from("launch_state").select("stage").maybeSingle(),
      supabase.from("feature_flags").select("key, enabled").in("key", ["module.puffin_card", "module.puffin_coming_soon", "module.charity", "module.islander", "module.freebay", "module.for_sale", "signups.approval", "signups.email_approval", "module.local_radio", "module.radio"]),
      supabase.rpc("donation_page"),
      supabase.from("site_settings").select("value").eq("key", "social.links").maybeSingle(),
    ]);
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
      socialLinks: social.error ? state.socialLinks : parseSocialLinks(social.data?.value),
    };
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
