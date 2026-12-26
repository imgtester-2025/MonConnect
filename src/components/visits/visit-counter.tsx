"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { isStandalone } from "@/components/app/use-install";
import { looksLikeBot } from "@/lib/business/model";
import { publicEnv } from "@/lib/env";
import { getSupabase } from "@/lib/supabase/client";
import {
  asksNotToBeCounted, carriesOn, handedOver, VISIT_BEAT_MS, VISIT_GAP_MS, VISIT_OPT_OUT_KEY, visitPage, visitSource,
  type VisitDevice, type VisitSource,
} from "@/lib/visits";

// Kept in memory only, so counting stores nothing on the visitor's device.
let visit: { id: string; source: VisitSource; isNew: boolean; sentAt: number } | null = null;
let stopped = false;

function optedOut(): boolean {
  let choice: string | null = null;
  try {
    choice = window.localStorage.getItem(VISIT_OPT_OUT_KEY);
  } catch {
    // Storage is blocked, so there is no saved choice.
  }
  return asksNotToBeCounted(navigator, choice);
}

function device(): VisitDevice {
  if (!window.matchMedia("(pointer: coarse)").matches) return "computer";
  return Math.min(window.screen.width, window.screen.height) < 600 ? "phone" : "tablet";
}

const source = (referrer: string, search: string) => visitSource({ referrer, search, userAgent: navigator.userAgent, standalone: isStandalone() });

function startVisit(): NonNullable<typeof visit> {
  const passedOn = handedOver(window.location.hash);
  if (passedOn) window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
  const [navigation] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  return {
    id: crypto.randomUUID(),
    source: passedOn ?? source(document.referrer, window.location.search),
    isNew: passedOn !== null || !carriesOn(navigation?.type, document.referrer, window.location.hostname),
    sentAt: 0,
  };
}

async function send(pathname: string, view: boolean) {
  const supabase = getSupabase();
  const place = visitPage(pathname);
  if (!supabase || !place || stopped || optedOut() || looksLikeBot(navigator.userAgent, Boolean(navigator.webdriver))) return;
  visit ??= startVisit();
  const now = Date.now();
  if (visit.sentAt && now - visit.sentAt > VISIT_GAP_MS) visit = { id: crypto.randomUUID(), source: source("", ""), isNew: true, sentAt: 0 };
  visit.sentAt = now;
  const sent = visit;
  const { data, error } = await supabase.rpc("record_visit", {
    p_visit: visit.id, p_page: place.page, p_language: place.language, p_view: view, p_new: visit.isNew, p_source: visit.source, p_device: device(),
  });
  if (data === false) stopped = true;
  // Counted, so coming back to this page later carries on the same visit.
  if (!error) sent.isNew = false;
}

/** Sent with keepalive, which supabase-js can't do, so it still goes as the page closes. */
function leave() {
  if (!visit?.sentAt || stopped) return;
  void fetch(`${publicEnv.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/leave_visit`, {
    method: "POST",
    keepalive: true,
    headers: { "Content-Type": "application/json", apikey: publicEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY! },
    body: JSON.stringify({ p_visit: visit.id }),
  }).catch(() => undefined);
}

/** Counts visits for the site's statistics, without cookies or anything that identifies the visitor. Shows nothing. */
export function VisitCounter() {
  const pathname = usePathname();

  useEffect(() => {
    void send(pathname, true);
    const beat = () => {
      if (document.visibilityState === "visible") void send(pathname, false);
    };
    const timer = window.setInterval(beat, VISIT_BEAT_MS);
    document.addEventListener("visibilitychange", beat);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", beat);
    };
  }, [pathname]);

  useEffect(() => {
    window.addEventListener("pagehide", leave);
    return () => window.removeEventListener("pagehide", leave);
  }, []);

  return null;
}
