"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchMapBasics } from "@/components/live-map/hooks";
import { readSaved, writeSaved, type DefibData } from "@/lib/defibs";
import { helpPlaces, type HelpPlaceRow } from "@/lib/local-help";
import { withBase } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

async function fetchDefibs(): Promise<DefibData | null> {
  const supabase = getSupabase();
  if (!supabase) return null;
  const signal = AbortSignal.timeout(12_000);
  const [places, basics] = await Promise.all([
    supabase.from("community_services")
      .select("id, kind, name, name_cy, address, postcode, telephone, website, details, source, source_url, checked_at, point")
      .eq("kind", "defibrillator").eq("active", true).not("point", "is", null).abortSignal(signal),
    fetchMapBasics(supabase, signal),
  ]);
  if (places.error || !places.data) return null;
  return { places: helpPlaces(places.data as unknown as HelpPlaceRow[]), ...basics };
}

/** The list of defibrillators. A copy saved earlier shows at once, then the current list replaces it. */
export function useDefibs() {
  const [data, setData] = useState<DefibData | null>(null);
  const [state, setState] = useState<"loading" | "current" | "failed">("loading");
  const [savedAt, setSavedAt] = useState<string | null>(null);

  const load = useCallback(async () => {
    const fresh = navigator.onLine ? await fetchDefibs().catch(() => null) : null;
    if (!fresh) return setState((s) => (s === "current" ? s : "failed"));
    setData(fresh);
    setState("current");
    if (fresh.places.length) writeSaved(fresh);
  }, []);

  useEffect(() => {
    const saved = readSaved();
    if (saved) {
      setData(saved);
      setSavedAt(saved.savedAt);
    }
    void load();
    const again = () => void load();
    window.addEventListener("online", again);
    return () => window.removeEventListener("online", again);
  }, [load]);

  return { data, state, savedAt, load };
}

/** Asks the service worker to keep this page and the files it needs, for opening with no signal. */
export function useKeepOffline(ready: boolean) {
  useEffect(() => {
    if (!ready || process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    void navigator.serviceWorker.ready.then((r) => {
      const assets = performance.getEntriesByType("resource").map((e) => e.name)
        .filter((name) => name.startsWith(window.location.origin + withBase("/_next/static/")));
      r.active?.postMessage({ type: "keep-page", page: window.location.origin + window.location.pathname, assets });
    });
  }, [ready]);
}
