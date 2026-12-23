"use client";

import { useSiteState } from "@/components/site-state";
import { format, type Dictionary } from "@/lib/i18n";

/**
 * MônFM's own "Listen" page. We only link to it: its terms don't allow the audio to be
 * distributed without written permission, so don't embed the player or the stream here.
 */
const STATION = { name: "MônFM", url: "https://www.monfm.co.uk/radioplayer/" };

/** Shown on Communities while an administrator has Local radio switched on. */
export function LocalRadioCard({ t }: { t: Dictionary }) {
  const r = t.community.radio;
  if (!useSiteState().localRadio) return null;
  return (
    <section aria-labelledby="local-radio" data-local-radio className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border-l-8 border-sun-400 bg-white p-5 shadow-sm">
      <div>
        <h2 id="local-radio" className="text-2xl text-sea-900">{r.title}</h2>
        <p className="text-slate-700">{format(r.body, { station: STATION.name })}</p>
      </div>
      <a href={STATION.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-full bg-teal-700 px-4 py-2 font-bold text-white hover:bg-sea-900">
        {format(r.listen, { station: STATION.name })}
        <span className="sr-only"> ({r.newTab})</span>
      </a>
    </section>
  );
}
