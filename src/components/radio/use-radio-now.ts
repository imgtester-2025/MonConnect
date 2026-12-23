"use client";

import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";
import { silent, type RadioNow } from "../../../supabase/functions/_shared/radio";

const everyMs = 20_000;

/** What the station is playing, asked again while someone is looking. Undefined until the first answer. */
export function useRadioNow(active: boolean): RadioNow | undefined {
  const [now, setNow] = useState<RadioNow>();
  useEffect(() => {
    if (!active) return;
    const supabase = getSupabase();
    if (!supabase) return setNow(silent("unavailable"));
    let gone = false;
    const load = async () => {
      if (document.visibilityState !== "visible") return;
      const { data, error } = await supabase.functions.invoke("radio-now", { body: {}, signal: AbortSignal.timeout(10_000) });
      if (!gone) setNow(error ? silent("unavailable") : (data as RadioNow));
    };
    void load();
    const timer = setInterval(() => void load(), everyMs);
    document.addEventListener("visibilitychange", load);
    return () => {
      gone = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [active]);
  return now;
}
