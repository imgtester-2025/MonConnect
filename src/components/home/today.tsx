"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { WeatherNow } from "@/components/home/weather";
import { HomeAlerts } from "@/components/news/updates";
import { BridgeAlerts } from "@/components/travel/bridge-status";
import type { Dictionary, Locale } from "@/lib/i18n";
import { longDay } from "@/lib/long-day";
import { href } from "@/lib/routes";
import { sunTimes } from "@/lib/sun";
import { useWeatherSpot } from "@/lib/weather";

/** The date, daylight, local weather, official alerts and ways to get about, together at the top of the page. */
export function TodayPanel({ locale, t }: { locale: Locale; t: Dictionary }) {
  const d = t.explore.today;
  // Set in the browser: the page itself is built ahead of time, on another day.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const time = (x: Date) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" }).format(x);
  const spot = useWeatherSpot();
  const sun = now && sunTimes(now, spot ?? undefined);
  const link = "font-semibold text-teal-700 underline underline-offset-2";
  return (
    <section aria-labelledby="today-heading" className="grid overflow-hidden rounded-2xl bg-white shadow-sm lg:grid-cols-[32rem_1fr_14rem]">
      <div className="bg-sun-400 p-6 text-sea-950 sm:grid sm:grid-cols-[12rem_1fr] sm:gap-6">
        <div>
          <h2 id="today-heading" className="text-2xl">{d.title}</h2>
          <p className="mt-1 min-h-6 font-semibold">{now && longDay(now, locale)}</p>
          <dl className="mt-3 grid min-h-14 grid-cols-2 gap-2" data-sun>
            {sun && ([[d.sunrise, sun.sunrise], [d.sunset, sun.sunset]] as const).map(([label, at]) => (
              <div key={label}>
                <dt className="text-sm">{label}</dt>
                <dd className="font-display text-2xl font-semibold tabular-nums">{time(at)}</dd>
              </div>
            ))}
          </dl>
        </div>
        {now && spot && <WeatherNow locale={locale} t={t} now={now} spot={spot} />}
      </div>
      <div className="border-coral-500 p-6 max-lg:border-t-8 lg:border-l-8">
        <h3 className="text-xl text-sea-900">{t.home.alertsTitle}</h3>
        <BridgeAlerts locale={locale} t={t} />
        <HomeAlerts locale={locale} t={t} />
      </div>
      <div className="p-6 max-lg:border-t max-lg:border-slate-200">
        <h3 className="text-xl text-sea-900">{d.aboutTitle}</h3>
        <ul className="mt-2 space-y-2">
          <li><Link className={link} href={`${href(locale, "travel")}#trains`}>{d.trains}</Link></li>
          <li><Link className={link} href={`${href(locale, "travel")}#buses`}>{d.buses}</Link></li>
          <li><Link className={link} href={`${href(locale, "travel")}#ferries`}>{d.ferries}</Link></li>
          <li><Link className={link} href={`${href(locale, "whats-on")}?range=week`}>{d.whatsOn}</Link></li>
        </ul>
      </div>
    </section>
  );
}
