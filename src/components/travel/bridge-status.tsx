"use client";

import { useEffect, useState } from "react";
import { formatDay } from "@/components/marketplace/shared";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { getSupabase } from "@/lib/supabase/client";
import { bridgeAlertsUrl, bridgeWindUrl, clockTime, roadMapUrl, speedLimit, type BridgeStatus } from "@/lib/travel";

const refreshMs = 5 * 60_000;
const staleMs = 15 * 60_000;

/** The Britannia Bridge, such as speed limits in high winds, and incidents on the A55 and Menai Bridge, from Traffic Wales. */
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
  // An answer from before road incidents were added has no list of them: say nothing about roads then.
  const groups = [
    { key: "bridge", title: b.title, none: b.none, list: bridge?.alerts ?? [] },
    ...(bridge?.roads ? [{ key: "roads", title: b.roadsTitle, none: b.roadsNone, list: bridge.roads }] : []),
  ];
  return (
    <div className="mt-3" data-roads={bridge ? "live" : "unavailable"}>
      <div aria-live="polite" className="space-y-2">
        {!bridge && <p className="rounded-lg bg-slate-100 p-3 text-sm text-slate-700">{b.unavailable}</p>}
        {bridge && groups.map((g) => (
          <div key={g.key} className={`rounded-lg p-3 ${g.list.length > 0 ? "bg-alert-100 text-alert-700" : "bg-slate-100 text-slate-700"}`} data-road-group={g.key}>
            <p className="font-semibold">{g.title}</p>
            {g.list.length === 0 && <p className="mt-1 text-sm">{g.none}</p>}
            {g.list.length > 0 && (
              <ul className="space-y-2">
                {g.list.map((a) => {
                  const welsh = locale === "cy" && a.text_cy;
                  const url = (welsh && a.link_cy) || a.link_en;
                  const limit = speedLimit(a.text_en);
                  return (
                    <li key={a.ref} className="mt-1 flex items-center gap-3">
                      {limit && <SpeedSign limit={limit} />}
                      <div className="min-w-0">
                        <p lang={locale === "cy" && !welsh ? "en" : undefined}>{(welsh || a.text_en).replaceAll(" : ", " · ")}</p>
                        {a.updated_at && <span className="mr-3 text-sm">{format(b.updated, { date: formatDay(a.updated_at, locale), time: clockTime(a.updated_at) })}</span>}
                        {url && <a href={url} target="_blank" rel="noopener noreferrer" className={`text-sm ${link}`}>{b.details}</a>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-slate-700">
        <a href={bridgeAlertsUrl[locale]} target="_blank" rel="noopener noreferrer" className={link}>{b.source}</a>
        {" © "}{b.crown}
        {bridge?.checked_at && <> · {format(b.checked, { time: clockTime(bridge.checked_at) })}</>}
        {" · "}
        <a href={bridgeWindUrl[locale]} target="_blank" rel="noopener noreferrer" className={link}>{b.rules}</a>
      </p>
      <p className="mt-1 text-xs text-slate-700">
        {b.localRoads}{" "}
        <a href={roadMapUrl[locale]} target="_blank" rel="noopener noreferrer" className={link}>{b.roadMap}</a>
      </p>
    </div>
  );
}

/** The UK speed limit sign: black figures on white in a red ring. The limit is always written beside it. */
function SpeedSign({ limit }: { limit: number }) {
  return (
    <svg viewBox="0 0 100 100" className="size-16 shrink-0" aria-hidden data-speed-sign={limit}>
      <circle cx="50" cy="50" r="49.5" fill="#fff" />
      <circle cx="50" cy="50" r="42" fill="#fff" stroke="#d4121a" strokeWidth="12" />
      <text x="50" y="50" dy=".36em" textAnchor="middle" fill="#000" fontFamily="Arial, Helvetica, sans-serif" fontWeight="700" fontSize="48" letterSpacing="-1.5">{limit}</text>
    </svg>
  );
}
