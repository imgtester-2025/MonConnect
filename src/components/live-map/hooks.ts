"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Tiles, Town } from "@/lib/live-map";
import type { Spot } from "@/lib/local-help";
import { getSupabase } from "@/lib/supabase/client";
import { pointFromHex } from "@/lib/weather";

export interface MapBasics {
  towns: Town[];
  tiles: Tiles | null;
}

/** What every live map needs: the island's towns and villages, and where the map pictures come from. */
export async function fetchMapBasics(supabase: SupabaseClient, signal: AbortSignal): Promise<MapBasics> {
  const [towns, settings] = await Promise.all([
    supabase.from("locations").select("slug, name_en, name_cy, point").in("kind", ["town", "village"])
      .eq("on_anglesey", true).eq("active", true).abortSignal(signal),
    supabase.from("site_settings").select("key, value").in("key", ["map.tile_url", "map.attribution"]).abortSignal(signal),
  ]);
  const v = Object.fromEntries((settings.data ?? []).map((r) => [r.key, r.value]));
  return {
    towns: ((towns.data ?? []) as (Omit<Town, "lat" | "lon"> & { point: string | null })[]).flatMap(({ point, ...town }) => {
      const at = pointFromHex(point);
      return at ? [{ ...town, ...at }] : [];
    }),
    tiles: typeof v["map.tile_url"] === "string" ? { url: v["map.tile_url"], attribution: String(v["map.attribution"] ?? "") } : null,
  };
}

export function useMapBasics(): MapBasics {
  const [basics, setBasics] = useState<MapBasics>({ towns: [], tiles: null });
  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) return;
    let left = false;
    void fetchMapBasics(supabase, AbortSignal.timeout(12_000)).then((b) => { if (!left) setBasics(b); }).catch(() => {});
    return () => { left = true; };
  }, []);
  return basics;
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
