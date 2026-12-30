"use client";

import { useEffect, useState } from "react";
import { formatDay } from "@/components/marketplace/shared";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { getSupabase } from "@/lib/supabase/client";
import { bridgeAlertsUrl, bridgeWindUrl, clockTime, type BridgeStatus } from "@/lib/travel";

const refreshMs = 5 * 60_000;
const staleMs = 15 * 60_000;

/** Restrictions on the Britannia Bridge from Traffic Wales, such as speed limits and closures in high winds. */
export function BridgeAlerts({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const b = t.travel.bridge;
  // Undefined while loading; null when it couldn't be checked, which must never read as "no restrictions".
  const [bridge, setBridge] = useState<BridgeStatus | null>();

  useEffect(() => {
    if (!supabase) return;
    let gone = false;
    let last = 0;
    let good = 0;
    const load = async () => {
      if (document.visibilityState !== "visible" || Date.now() - last < refreshMs) return;
      last = Date.now();
      const { data, error } = await supabase.functions.invoke("bridge-status", { body: {}, signal: AbortSignal.timeout(20_000) });
      if (gone) return;
      if (!error && (data as BridgeStatus | null)?.status === "live") {
        good = Date.now();
        setBridge(data as BridgeStatus);
      } else {
        last = 0;
        // One failed refresh keeps the last answer and its time, but only for a few minutes.
        if (Date.now() - good > staleMs) setBridge(null);
      }
    };
    void load();
    const timer = setInterval(() => void load(), 60_000);
    document.addEventListener("visibilitychange", load);
    return () => {
      gone = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [supabase]);

  if (!supabase || bridge === undefined) return null;
  const link = "font-semibold underline underline-offset-2";
  const alerts = bridge?.alerts ?? [];
  return (
    <div className={`mt-3 rounded-lg p-3 ${alerts.length > 0 ? "bg-alert-100 text-alert-700" : "bg-slate-100 text-slate-700"}`}
      data-bridge={!bridge ? "unavailable" : alerts.length > 0 ? "alert" : "none"}>
      <p className="font-semibold">{b.title}</p>
      <div aria-live="polite">
        {!bridge && <p className="mt-1 text-sm">{b.unavailable}</p>}
        {bridge && alerts.length === 0 && <p className="mt-1 text-sm">{b.none}</p>}
        {alerts.length > 0 && (
          <ul className="space-y-2">
            {alerts.map((a) => {
              const welsh = locale === "cy" && a.text_cy;
              const url = (welsh && a.link_cy) || a.link_en;
              return (
                <li key={a.ref} className="mt-1">
                  <p lang={locale === "cy" && !welsh ? "en" : undefined}>{(welsh || a.text_en).replaceAll(" : ", " · ")}</p>
                  {a.updated_at && <span className="mr-3 text-sm">{format(b.updated, { date: formatDay(a.updated_at, locale), time: clockTime(a.updated_at) })}</span>}
                  {url && <a href={url} target="_blank" rel="noopener noreferrer" className={`text-sm ${link}`}>{b.details}</a>}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <p className="mt-2 text-xs">
        <a href={bridgeAlertsUrl[locale]} target="_blank" rel="noopener noreferrer" className={link}>{b.source}</a>
        {" © "}{b.crown}
        {bridge?.checked_at && <> · {format(b.checked, { time: clockTime(bridge.checked_at) })}</>}
        {" · "}
        <a href={bridgeWindUrl[locale]} target="_blank" rel="noopener noreferrer" className={link}>{b.rules}</a>
      </p>
    </div>
  );
}
