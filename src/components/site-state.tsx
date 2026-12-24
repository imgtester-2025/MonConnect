"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { LaunchStage } from "@/lib/admin/access";
import type { DonationPage } from "@/lib/donations";
import { isPuffinCardInBuild } from "@/lib/env";
import { getSupabase } from "@/lib/supabase/client";

interface SiteState {
  status: "loading" | "ready" | "error";
  stage: LaunchStage | null;
  puffinCard: boolean;
  localRadio: boolean;
  radio: boolean;
  /** Null until it has loaded, or if it couldn't be. */
  donations: DonationPage | null;
}

// Starts from what the build knew, so the first render matches the static page.
const initial: SiteState = { status: "loading", stage: null, puffinCard: isPuffinCardInBuild, localRadio: false, radio: false, donations: null };
let state = initial;
let started = false;
const listeners = new Set<() => void>();

/** Re-reads the administrator's switches; call it after changing one. */
export async function refreshSiteState(): Promise<void> {
  const supabase = getSupabase();
  if (!supabase) {
    state = { ...state, status: "error" };
  } else {
    const [launch, flags, donations] = await Promise.all([
      supabase.from("launch_state").select("stage").maybeSingle(),
      supabase.from("feature_flags").select("key, enabled").in("key", ["module.puffin_card", "module.local_radio", "module.radio"]),
      supabase.rpc("donation_page"),
    ]);
    const flag = (key: string, before: boolean) => flags.data?.find((f) => f.key === key)?.enabled ?? before;
    state = {
      status: launch.error || !launch.data ? "error" : "ready",
      stage: (launch.data?.stage as LaunchStage | undefined) ?? null,
      puffinCard: flag("module.puffin_card", state.puffinCard),
      localRadio: flag("module.local_radio", state.localRadio),
      radio: flag("module.radio", state.radio),
      donations: (donations.data as DonationPage | null) ?? null,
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

/** Shows its children only while the Puffin Card section is switched on. */
export function PuffinCardOnly({ children, fallback = null }: { children: React.ReactNode; fallback?: React.ReactNode }) {
  return useSiteState().puffinCard ? <>{children}</> : <>{fallback}</>;
}

/** Shows its children only while the community radio is switched on. */
export function RadioOnly({ children }: { children: React.ReactNode }) {
  return useSiteState().radio ? <>{children}</> : null;
}
