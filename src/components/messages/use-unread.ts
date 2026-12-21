"use client";

import { useCallback, useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";

export interface UnreadCounts {
  market: number;
  team: number;
  staff: number;
}

/** Fired after something is read or sent, so every badge on the page updates at once. */
export const MESSAGES_CHANGED = "mc-messages-changed";
export const announceMessagesChanged = () => window.dispatchEvent(new Event(MESSAGES_CHANGED));

const POLL_MS = 60_000;

/** Unread counts for the signed-in member (null when signed out or unavailable). */
export function useUnreadMessages(signedIn: boolean): UnreadCounts | null {
  const [counts, setCounts] = useState<UnreadCounts | null>(null);
  const load = useCallback(async () => {
    const supabase = getSupabase();
    if (!supabase || !signedIn) return setCounts(null);
    const { data, error } = await supabase.rpc("my_unread_messages");
    setCounts(error || !data ? null : (data as UnreadCounts));
  }, [signedIn]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, POLL_MS);
    const onChange = () => void load();
    window.addEventListener(MESSAGES_CHANGED, onChange);
    window.addEventListener("focus", onChange);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(MESSAGES_CHANGED, onChange);
      window.removeEventListener("focus", onChange);
    };
  }, [load]);
  return counts;
}
