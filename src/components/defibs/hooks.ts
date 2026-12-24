"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { readSaved, writeSaved, type DefibData, type Town } from "@/lib/defibs";
import { helpPlaces, type HelpPlaceRow, type Spot } from "@/lib/local-help";
import { withBase } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";
import { pointFromHex } from "@/lib/weather";

async function fetchDefibs(): Promise<DefibData | null> {
  const supabase = getSupabase();
  if (!supabase) return null;
  const signal = AbortSignal.timeout(12_000);
  const [places, towns, settings] = await Promise.all([
    supabase.from("community_services")
      .select("id, kind, name, name_cy, address, postcode, telephone, website, details, source, source_url, checked_at, point")
      .eq("kind", "defibrillator").eq("active", true).not("point", "is", null).abortSignal(signal),
    supabase.from("locations").select("slug, name_en, name_cy, point").in("kind", ["town", "village"])
      .eq("on_anglesey", true).eq("active", true).abortSignal(signal),
    supabase.from("site_settings").select("key, value").in("key", ["map.tile_url", "map.attribution"]).abortSignal(signal),
  ]);
  if (places.error || !places.data) return null;
  const v = Object.fromEntries((settings.data ?? []).map((r) => [r.key, r.value]));
  return {
    places: helpPlaces(places.data as unknown as HelpPlaceRow[]),
    towns: ((towns.data ?? []) as (Omit<Town, "lat" | "lon"> & { point: string | null })[]).flatMap(({ point, ...town }) => {
      const at = pointFromHex(point);
      return at ? [{ ...town, ...at }] : [];
    }),
    tiles: typeof v["map.tile_url"] === "string" ? { url: v["map.tile_url"], attribution: String(v["map.attribution"] ?? "") } : null,
  };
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

export interface Position extends Spot {
  accuracy: number;
  at: number;
}
export type Tracking = "off" | "finding" | "on" | "lost" | "denied" | "unsupported";

/**
 * The reader's live position, only while they ask for it. It stays in this page's memory: nothing
 * here sends or stores it. The screen is kept awake so the map can be followed while moving.
 */
export function useTracking() {
  const [state, setState] = useState<Tracking>("off");
  const [position, setPosition] = useState<Position | null>(null);
  const watch = useRef<number | null>(null);
  const wake = useRef<WakeLockSentinel | null>(null);

  const release = useCallback(() => {
    if (watch.current !== null) navigator.geolocation.clearWatch(watch.current);
    watch.current = null;
    void wake.current?.release().catch(() => {});
    wake.current = null;
  }, []);

  const follow = useCallback(() => {
    release();
    const id = navigator.geolocation.watchPosition(
      ({ coords }) => {
        setPosition({ lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy, at: Date.now() });
        setState("on");
      },
      (e) => {
        if (e.code !== e.PERMISSION_DENIED) return setState("lost");
        release();
        setPosition(null);
        setState("denied");
      },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 5_000 },
    );
    watch.current = id;
    void navigator.wakeLock?.request("screen").then((lock) => {
      if (watch.current === id) wake.current = lock;
      else void lock.release();
    }).catch(() => {});
  }, [release]);

  const start = useCallback(() => {
    if (!("geolocation" in navigator)) return setState("unsupported");
    setState("finding");
    follow();
  }, [follow]);

  const stop = useCallback(() => {
    release();
    setPosition(null);
    setState("off");
  }, [release]);

  useEffect(() => {
    // Someone who has already allowed location here doesn't need another tap.
    let left = false;
    void navigator.permissions?.query({ name: "geolocation" }).then((p) => {
      if (!left && p.state === "granted" && watch.current === null) start();
    }).catch(() => {});
    // Phones pause location and drop the wake lock while the page is hidden, as when a maps app is open.
    const back = () => {
      if (document.visibilityState === "visible" && watch.current !== null) follow();
    };
    document.addEventListener("visibilitychange", back);
    return () => {
      left = true;
      document.removeEventListener("visibilitychange", back);
      release();
    };
  }, [start, follow, release]);

  return { state, position, start, stop };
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
