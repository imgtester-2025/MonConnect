"use client";

import { useCallback, useEffect, useState } from "react";
import { inputClass } from "@/components/auth/field";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { byName } from "@/lib/sort";
import { getSupabase } from "@/lib/supabase/client";
import {
  compass, covered, degrees, gpsSpot, hoursToShow, isNight, mph, placeSpot, pointFromHex, saveSpot, skyOf,
  type Sky, type Weather, type WeatherPlace, type WeatherSpot,
} from "@/lib/weather";

const refreshMs = 10 * 60_000;

type Fact = { label: string; value: string };

/** The forecast and daylight for the visitor's place, and the control that changes the place. */
export function WeatherNow({ locale, t, now, spot, sun }: { locale: Locale; t: Dictionary; now: Date; spot: WeatherSpot; sun: Fact[] }) {
  const supabase = getSupabase();
  const w = t.explore.weather;
  const { lat, lon } = spot;
  // Undefined while loading; the point is kept so one place's weather never shows under another's name.
  const [loaded, setLoaded] = useState<{ lat: number; lon: number; weather: Weather | null }>();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    let gone = false;
    let last = 0;
    const load = async () => {
      if (document.visibilityState !== "visible" || Date.now() - last < refreshMs) return;
      last = Date.now();
      const ask = () => supabase.functions.invoke("weather", { body: { lat, lon }, signal: AbortSignal.timeout(12_000) });
      let { data, error } = await ask();
      // One dropped request shouldn't cost the visitor the weather: ask again now, then every minute.
      if (error && !gone) ({ data, error } = await ask());
      if (gone) return;
      if (error || (data as Weather).status !== "live") last = 0;
      // A failed refresh keeps the forecast already shown; hoursToShow drops it once it runs out.
      setLoaded((old) => (error && old?.lat === lat && old.lon === lon ? old : { lat, lon, weather: error ? null : (data as Weather) }));
    };
    void load();
    const timer = setInterval(() => void load(), 60_000);
    document.addEventListener("visibilitychange", load);
    return () => {
      gone = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [supabase, lat, lon]);

  const current = loaded && loaded.lat === lat && loaded.lon === lon ? loaded : null;
  const shown = hoursToShow(current?.weather ?? null, now.getTime());
  const sky = shown && skyOf(shown.now.symbol);
  const time = (iso: string) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" }).format(new Date(iso));
  const near = locale === "cy" ? spot.name_cy : spot.name_en;
  const place = spot.kind === "gps" ? (near ? format(w.near, { place: near }) : w.yourLocation) : near;

  const facts: Fact[] = [];
  if (shown && shown.now.wind !== null) {
    const from = shown.now.wind_from === null ? "" : ` ${w.compass[compass(shown.now.wind_from)]}`;
    facts.push({ label: w.wind, value: format(w.mph, { speed: String(mph(shown.now.wind)) }) + from });
  }
  if (shown && shown.now.rain !== null) {
    facts.push({ label: w.rain, value: `${new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1 }).format(shown.now.rain)} mm` });
  }
  // Daylight is calculated, so it shows even when the forecast can't.
  facts.push(...sun);

  return (
    <div className="mt-4 border-t border-sea-950/25 pt-4" data-weather={shown ? "live" : supabase && !current ? "loading" : "unavailable"}>
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-sans text-base font-bold" data-weather-place>{place}</h3>
        <button type="button" aria-expanded={open} aria-controls="weather-place" onClick={() => setOpen(!open)}
          className="shrink-0 py-1 text-sm font-semibold underline underline-offset-2">
          {open ? w.close : w.change}
        </button>
      </div>
      {open && <PlacePicker locale={locale} t={t} spot={spot} done={() => setOpen(false)} />}
      <div className="sm:max-lg:grid sm:max-lg:grid-cols-2 sm:max-lg:items-center sm:max-lg:gap-6">
        <div aria-live="polite">
          {shown ? (
            <div className="mt-2 flex items-center gap-4">
              {sky && <SkyIcon sky={sky} night={isNight(shown.now.symbol)} className="size-16 shrink-0" />}
              <p>
                <span className="block font-display text-5xl font-semibold leading-none tabular-nums">{degrees(shown.now.temp)}C</span>
                {sky && <span className="mt-1 block font-semibold leading-tight">{w.sky[sky]}</span>}
              </p>
            </div>
          ) : (
            <p className="mt-2 text-sm">{supabase && !current ? w.loading : w.unavailable}</p>
          )}
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3">
          {facts.map((f) => (
            <div key={f.label}>
              <dt className="text-sm">{f.label}</dt>
              <dd className="font-semibold tabular-nums">{f.value}</dd>
            </div>
          ))}
        </dl>
      </div>
      {shown && (
        <>
          {shown.later.length > 0 && (
            <ul className="mt-4 grid grid-cols-3 gap-1 rounded-xl bg-white/50 p-2 text-center text-sm">
              {shown.later.map((h) => {
                const s = skyOf(h.symbol);
                return (
                  <li key={h.time}>
                    <span className="block tabular-nums">{time(h.time)}</span>
                    {s && <SkyIcon sky={s} night={isNight(h.symbol)} className="mx-auto size-8" />}
                    {s && <span className="sr-only">{w.sky[s]}</span>}
                    <span className="block font-semibold tabular-nums">{degrees(h.temp)}</span>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-3 text-xs">
            <a className="underline underline-offset-2" href="https://www.met.no/en" target="_blank" rel="noopener noreferrer">MET Norway</a>
            {" · "}
            <a className="underline underline-offset-2" href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>
            {current?.weather?.updated_at && <> · {format(w.updated, { time: time(current.weather.updated_at) })}</>}
          </p>
        </>
      )}
    </div>
  );
}

function PlacePicker({ locale, t, spot, done }: { locale: Locale; t: Dictionary; spot: WeatherSpot; done: () => void }) {
  const supabase = getSupabase();
  const w = t.explore.weather;
  const [places, setPlaces] = useState<WeatherPlace[] | null>(null);
  const [state, setState] = useState<"idle" | "finding" | "denied" | "failed" | "tooFar">("idle");

  const load = useCallback(async (): Promise<WeatherPlace[]> => {
    if (!supabase) return [];
    const { data } = await supabase.from("locations").select("slug, name_en, name_cy, point").in("kind", ["town", "village"])
      .eq("on_anglesey", true).eq("active", true).order(locale === "cy" ? "name_cy" : "name_en");
    return ((data ?? []) as { slug: string; name_en: string; name_cy: string; point: string | null }[]).flatMap(({ point, ...p }) => {
      const at = pointFromHex(point);
      return at ? [{ ...p, ...at }] : [];
    });
  }, [supabase, locale]);
  useEffect(() => {
    let gone = false;
    void load().then((list) => !gone && setPlaces(list));
    return () => {
      gone = true;
    };
  }, [load]);

  const locate = () => {
    if (!("geolocation" in navigator)) return setState("failed");
    setState("finding");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (!covered(coords.latitude, coords.longitude)) return setState("tooFar");
        saveSpot(gpsSpot(coords.latitude, coords.longitude, places ?? []));
        done();
      },
      (e) => setState(e.code === e.PERMISSION_DENIED ? "denied" : "failed"),
      { timeout: 15_000, maximumAge: 5 * 60_000 },
    );
  };

  return (
    <div id="weather-place" className="my-2 rounded-xl bg-white p-3">
      <button type="button" onClick={locate} disabled={state === "finding" || places === null}
        className="w-full rounded-full bg-sea-900 px-4 py-2 text-sm font-bold text-white hover:bg-sea-950 disabled:opacity-60">
        {state === "finding" ? w.finding : w.useMine}
      </button>
      <label className="mt-3 block text-sm font-medium" htmlFor="weather-select">
        {w.choose}
        <select id="weather-select" className={inputClass} value={spot.kind === "place" ? spot.slug ?? "" : ""}
          onChange={(e) => {
            const p = places?.find((x) => x.slug === e.target.value);
            if (!p) return;
            saveSpot(placeSpot(p));
            done();
          }}>
          {!(spot.kind === "place" && places?.some((p) => p.slug === spot.slug)) && <option value={spot.kind === "place" ? spot.slug ?? "" : ""}>{spot.kind === "place" ? (locale === "cy" ? spot.name_cy : spot.name_en) : w.select}</option>}
          {places && byName(places, locale).map((p) => <option key={p.slug} value={p.slug}>{locale === "cy" ? p.name_cy : p.name_en}</option>)}
        </select>
      </label>
      {(state === "denied" || state === "failed" || state === "tooFar") && <p role="alert" className="mt-2 text-sm font-semibold text-alert-700">{w[state]}</p>}
    </div>
  );
}

const cloud = "M14 36a8 8 0 0 1 1.2-15.9A12 12 0 0 1 38 18.5 9 9 0 0 1 37 36Z";
/** Line drawings in the text colour; the condition is always written beside them. */
function SkyIcon({ sky, night, className }: { sky: Sky; night: boolean; className: string }) {
  const open = sky === "sunny" || sky === "clear";
  const wet = !open && !["mostlySunny", "mostlyClear", "partlyCloudy", "cloudy"].includes(sky);
  const peeking = ["mostlySunny", "mostlyClear", "partlyCloudy", "showers", "heavyShowers"].includes(sky);
  const drops = { lightRain: [24], rain: [18, 30], heavyRain: [14, 24, 34], showers: [18, 30], heavyShowers: [14, 24, 34] }[sky as string];
  const sun = night ? (
    <path d="M28 8a13 13 0 1 0 12 18A11 11 0 0 1 28 8Z" fill="#fff" />
  ) : (
    <>
      <circle cx="24" cy="24" r="8" fill="#fff" />
      <path d="M24 6v5M24 37v5M6 24h5M37 24h5M11.3 11.3l3.5 3.5M33.2 33.2l3.5 3.5M36.7 11.3l-3.5 3.5M14.8 33.2l-3.5 3.5" />
    </>
  );
  return (
    <svg viewBox="0 0 48 48" className={className} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {open && sun}
      {peeking && <g transform="translate(16 -4) scale(.75)">{sun}</g>}
      {!open && (
        <g transform={wet ? "translate(0 -5)" : undefined}>
          <path d={cloud} fill="#fff" />
        </g>
      )}
      {drops?.map((x) => <path key={x} d={`M${x} 35l-2.5 7`} />)}
      {sky === "sleet" && <path d="M18 35l-2.5 7M30 36v.1M28 42v.1" />}
      {sky === "snow" && <path d="M15 36v.1M24 36v.1M33 36v.1M19 42v.1M29 42v.1" strokeWidth="4" />}
      {sky === "thunder" && <path d="M25 33l-5 6h6l-4 6" />}
      {sky === "fog" && <path d="M10 37h28M15 43h20" />}
    </svg>
  );
}
