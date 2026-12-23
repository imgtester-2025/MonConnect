"use client";

import { useEffect, useState } from "react";
import { Notice } from "@/components/auth/field";
import { PlayButton } from "@/components/radio/play-button";
import { usePlayer } from "@/components/radio/player";
import { useSiteState } from "@/components/site-state";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { radioColumns, type RadioStation } from "@/lib/radio";
import { getSupabase } from "@/lib/supabase/client";

const link = "font-semibold text-teal-700 underline";

export function RadioPage({ locale, t }: { locale: Locale; t: Dictionary }) {
  const r = t.radio;
  const site = useSiteState();
  const player = usePlayer();
  const [station, setStation] = useState<RadioStation | null | "failed">(null);

  useEffect(() => {
    const supabase = getSupabase();
    if (!site.radio) return;
    if (!supabase) return setStation("failed");
    void supabase.from("radio_station").select(radioColumns).maybeSingle<RadioStation>()
      .then(({ data, error }) => setStation(error || !data ? "failed" : data));
  }, [site.radio]);

  if (!site.radio && site.status !== "loading") return <Notice tone="info">{r.off}</Notice>;
  if (station === "failed") return <Notice tone="error">{r.loadFailed}</Notice>;
  if (!station) return <p className="text-slate-600">{r.loading}</p>;

  const about = locale === "cy" ? station.about_cy || station.about_en : station.about_en || station.about_cy;
  const aboutLang = about === station.about_cy && about !== station.about_en ? "cy" : "en-GB";
  const status = player.url === station.stream_url ? player.status : "stopped";
  const ownSite = station.listen_url && (
    <a href={station.listen_url} target="_blank" rel="noopener noreferrer"
      className="inline-block rounded-full bg-sun-400 px-6 py-3 text-lg font-bold text-sea-900 shadow-lg hover:bg-sun-300">
      {format(r.listenOnSite, { station: station.name })}
      <span className="sr-only"> ({r.newTab})</span>
    </a>
  );
  const links = [[station.schedule_url, r.schedule], [station.website, r.website]] as const;

  return (
    <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
      <section aria-labelledby="station" className="rounded-3xl bg-sea-900 p-6 text-white shadow-sm sm:p-10">
        <div className="flex items-center gap-5 sm:gap-8">
          {station.stream_url && <PlayButton url={station.stream_url} station={station.name} t={t} className="h-20 w-20 sm:h-28 sm:w-28" />}
          <div className="min-w-0">
            <h2 id="station" className="text-4xl text-white sm:text-5xl">{station.name}</h2>
            {station.stream_url && <p role="status" className="mt-1 text-lg text-sea-100">{r.status[status]}</p>}
          </div>
        </div>
        {about && <p lang={aboutLang} className="mt-6 max-w-2xl text-lg text-sea-50">{about}</p>}
        {(!station.stream_url || status === "failed") && ownSite && <p className="mt-6">{ownSite}</p>}
      </section>

      <section aria-labelledby="radio-details" className="rounded-3xl border-t-8 border-mint-300 bg-white p-6 shadow-sm">
        <h2 id="radio-details" className="text-2xl text-sea-900">{r.details}</h2>
        <dl className="mt-3 space-y-3">
          {station.frequencies && <div><dt className="text-sm text-slate-600">{r.onAir}</dt><dd className="font-semibold">{station.frequencies}</dd></div>}
          {station.telephone && <div><dt className="text-sm text-slate-600">{r.telephone}</dt><dd><a className={link} href={`tel:${station.telephone.replace(/[^0-9+]/g, "")}`}>{station.telephone}</a></dd></div>}
          {station.email && <div><dt className="text-sm text-slate-600">{r.email}</dt><dd className="break-words"><a className={link} href={`mailto:${station.email}`}>{station.email}</a></dd></div>}
        </dl>
        <ul className="mt-4 space-y-2">
          {links.map(([url, label]) => url && (
            <li key={label}><a className={link} href={url} target="_blank" rel="noopener noreferrer">{label}<span className="sr-only"> ({r.newTab})</span></a></li>
          ))}
        </ul>
      </section>
    </div>
  );
}
