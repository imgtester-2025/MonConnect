"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useDefibs, useKeepOffline } from "@/components/defibs/hooks";
import { LiveFinder, plainButton, type LiveItem } from "@/components/live-map/live-finder";
import { formatDay, localName } from "@/components/marketplace/shared";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { DEFIB_FINDER_URL, inLanguage, nearestWithin, telLink, type HelpPlace } from "@/lib/local-help";
import { href } from "@/lib/routes";

type Props = { locale: Locale; t: Dictionary };

/** Further than this, another defibrillator we don't know about is likely to be closer. */
const FAR_M = 5_000;
const link = "text-teal-700 underline";
const heart = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M12 21C5 15.4 2.5 12.3 2.5 8.6A5.1 5.1 0 0 1 12 6a5.1 5.1 0 0 1 9.5 2.6C21.5 12.3 19 15.4 12 21z"/><path fill="#166534" d="M13.2 7.2 8.6 13h2.900l-.9 4.500 4.800-6h-3z"/></svg>';

export function DefibFinder({ locale, t }: Props) {
  const d = t.defibs;
  const { data, state: listState, savedAt, load } = useDefibs();
  const [mapReady, setMapReady] = useState(false);
  useKeepOffline(mapReady && data !== null);

  // Defibrillators have no name of their own, so each is titled with the closest town or village.
  const items = useMemo(() => data && data.places.map((p): LiveItem => {
    const near = nearestWithin(p, data.towns, 5_000);
    const own = locale === "cy" && p.name_cy ? p.name_cy : p.name;
    return {
      id: p.id, lat: p.lat, lon: p.lon, marker: heart, markerClass: "defib-marker",
      title: near ? format(t.helpNear.placeNear, { name: own, place: localName(near, locale) }) : own,
      sub: inLanguage(p.details, "location", locale),
      details: <Access place={p} t={t} />,
    };
  }), [data, locale, t]);

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border-l-8 border-alert-700 bg-white p-4 shadow-sm sm:flex sm:items-center sm:gap-5">
        <a href={telLink("999")} className="inline-flex min-h-14 w-full shrink-0 items-center justify-center rounded-full bg-alert-700 px-7 text-xl font-bold text-white hover:bg-sea-900 sm:w-auto">{d.call}</a>
        <div className="mt-3 text-sm sm:mt-0 sm:text-base">
          <p className="font-semibold text-slate-900">{d.callFirst}</p>
          <p className="mt-1 text-slate-700">{d.alone}</p>
        </div>
      </section>

      {/* With no list at all, the notice below says so, and there is nothing to wait for. */}
      <LiveFinder locale={locale} t={t} items={items ?? (listState === "failed" ? noItems : null)} towns={data?.towns ?? noTowns} tiles={data?.tiles ?? null} alwaysWalk
        far={{ metres: FAR_M, text: d.far }} onMapReady={() => setMapReady(true)}
        text={{ start: d.start, label: d.mapLabel, nearest: d.nearest, others: d.others, all: d.all, pick: d.pick, none: listState === "failed" ? d.unavailable : t.helpNear.defibNone, arrived: d.arrived }}
        notice={listState === "failed" && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-sand-200 p-3 font-semibold text-sea-900">
            <p>{data && savedAt ? format(d.savedList, { date: formatDay(savedAt, locale) }) : d.unavailable}</p>
            <button type="button" onClick={() => void load()} className={plainButton}>{d.retry}</button>
          </div>
        )} />

      <div className="space-y-2 text-sm text-slate-700">
        <p className="font-semibold">{d.partial}</p>
        <p>{d.noSignal}</p>
        <p className="flex flex-wrap gap-x-5 gap-y-2">
          <a className={link} href={DEFIB_FINDER_URL} target="_blank" rel="noopener noreferrer">{t.helpNear.defibFinder}</a>
          <Link className={link} href={href(locale, "local-help")}>{t.helpNear.title}</Link>
        </p>
      </div>
    </div>
  );
}

const noItems: LiveItem[] = [];
const noTowns: never[] = [];

/** What the map says about getting to it. Unknown access hours are said, not left out. */
function Access({ place, t }: { place: HelpPlace; t: Dictionary }) {
  const info = place.details;
  const allDay = /^(24\/7|00:00-24:00)$/.test(info.opening_hours ?? "");
  return (
    <>
      {info.indoor && <p className="text-slate-700">{t.helpNear.indoors}</p>}
      {(info.opening_hours || !info.indoor) && <p className="text-slate-700">{allDay ? t.helpNear.allDay : (info.opening_hours ?? t.defibs.hoursUnknown)}</p>}
    </>
  );
}
