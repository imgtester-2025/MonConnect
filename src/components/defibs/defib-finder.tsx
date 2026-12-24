"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { inputClass } from "@/components/auth/field";
import { DefibMap } from "@/components/defibs/defib-map";
import { useDefibs, useKeepOffline, useTracking } from "@/components/defibs/hooks";
import { formatDay, localName } from "@/components/marketplace/shared";
import { formatKm } from "@/lib/community";
import { ARRIVED_M, directionTo, followNearest, googleMapsUrl, navigateUrl, POOR_ACCURACY_M, type Town } from "@/lib/defibs";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { isIos } from "@/lib/install";
import { DEFIB_FINDER_URL, inLanguage, nearestWithin, sortPlaces, telLink, type HelpPlace } from "@/lib/local-help";
import { href } from "@/lib/routes";
import { clockTime } from "@/lib/travel";

type Props = { locale: Locale; t: Dictionary };
type Listed = HelpPlace & { title: string; metres: number | null };

const SHOWN = 5;
/** Further than this, another defibrillator we don't know about is likely to be closer. */
const FAR_M = 5_000;
const link = "text-teal-700 underline";
const bigButton = "inline-flex min-h-14 w-full items-center justify-center rounded-full bg-teal-700 px-6 py-3 text-lg font-bold text-white hover:bg-sea-900";
const plainButton = "inline-flex min-h-11 items-center justify-center rounded-full border-2 border-teal-700 px-4 py-2 font-bold text-teal-700 hover:bg-teal-100";

const clock = (at: number) => clockTime(new Date(at).toISOString());

export function DefibFinder({ locale, t }: Props) {
  const d = t.defibs;
  const { data, state: listState, savedAt, load } = useDefibs();
  const { state: tracking, position, start, stop } = useTracking();
  const [town, setTown] = useState<Town | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [nearest, setNearest] = useState<string | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [all, setAll] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  useKeepOffline(mapReady && data !== null);

  const distance = useCallback((m: number) =>
    m < 1000 ? format(d.metres, { n: Math.max(10, Math.round(m / 10) * 10) }) : format(d.km, { n: formatKm(m, locale) }), [d, locale]);

  const towns = useMemo(() => [...(data?.towns ?? [])].sort((a, b) => localName(a, locale).localeCompare(localName(b, locale), locale)), [data, locale]);
  // Defibrillators have no name of their own, so each is titled with the closest town or village.
  const named = useMemo(() => (data?.places ?? []).map((p) => {
    const near = nearestWithin(p, data?.towns ?? [], 5_000);
    const own = locale === "cy" && p.name_cy ? p.name_cy : p.name;
    return { ...p, title: near ? format(t.helpNear.placeNear, { name: own, place: localName(near, locale) }) : own };
  }), [data, locale, t]);

  const from = position ?? town;
  const sorted: Listed[] = useMemo(() => {
    const rows = sortPlaces(named, from);
    return from ? rows : rows.sort((a, b) => a.title.localeCompare(b.title, locale));
  }, [named, from, locale]);

  const accuracy = position?.accuracy ?? 0;
  useEffect(() => setNearest((id) => followNearest(id, sorted, accuracy)), [sorted, accuracy]);
  const target = sorted.find((p) => p.id === (chosen ?? nearest)) ?? null;
  const others = sorted.filter((p) => p !== target);
  const shown = all ? others : others.slice(0, SHOWN);

  const pick = useCallback((id: string) => {
    setChosen(id);
    requestAnimationFrame(() => card.current?.scrollIntoView({ block: "nearest" }));
  }, []);
  const find = () => {
    setTown(null);
    setChosen(null);
    start();
  };
  const away = (p: Listed) => from && p.metres !== null && format(d.away, { distance: distance(p.metres), direction: d.directions[directionTo(from, p)] });

  const watching = tracking === "finding" || tracking === "on" || tracking === "lost";
  const problem = tracking === "denied" ? d.denied
    : tracking === "unsupported" ? d.unsupported
      : tracking === "lost" ? (position ? format(d.lost, { time: clock(position.at) }) : d.notFound) : null;

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border-l-8 border-alert-700 bg-white p-4 shadow-sm sm:flex sm:items-center sm:gap-5">
        <a href={telLink("999")} className="inline-flex min-h-14 w-full shrink-0 items-center justify-center rounded-full bg-alert-700 px-7 text-xl font-bold text-white hover:bg-sea-900 sm:w-auto">{d.call}</a>
        <div className="mt-3 text-sm sm:mt-0 sm:text-base">
          <p className="font-semibold text-slate-900">{d.callFirst}</p>
          <p className="mt-1 text-slate-700">{d.alone}</p>
        </div>
      </section>

      {watching ? (
        <div className="flex items-center justify-between gap-3">
          <div>
            {/* On a phone the details sit below the map, so the distance and the way there are repeated here. */}
            {target && away(target) && <p className="text-xl font-bold leading-tight text-slate-900 lg:hidden">{away(target)}</p>}
            <p className="flex flex-wrap items-center gap-x-3">
              <span role="status" className="text-sea-900">{tracking === "finding" ? d.finding : tracking === "on" ? d.tracking : ""}</span>
              <button type="button" onClick={stop} className={`min-h-11 font-semibold ${link}`}>{d.stop}</button>
            </p>
          </div>
          {target && position && (
            <a href={navigateUrl(target, "walking", navigator.userAgent, navigator.maxTouchPoints)} target="_blank" rel="noopener noreferrer"
              aria-label={format(d.opensMaps, { action: d.walk, name: target.title })}
              className="inline-flex min-h-14 shrink-0 items-center rounded-full bg-teal-700 px-5 text-lg font-bold text-white hover:bg-sea-900 lg:hidden">{d.walk}</a>
          )}
        </div>
      ) : (
        <div>
          <button type="button" onClick={find} className={bigButton}>{d.start}</button>
          <p className="mt-1 text-center text-sm text-slate-700">{d.startHint}</p>
        </div>
      )}
      {problem && <p role="alert" className="rounded-xl bg-alert-100 p-3 font-semibold text-alert-700">{problem}</p>}
      {listState === "failed" && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-sand-200 p-3 font-semibold text-sea-900">
          <p>{data && savedAt ? format(d.savedList, { date: formatDay(savedAt, locale) }) : d.unavailable}</p>
          <button type="button" onClick={() => void load()} className={plainButton}>{d.retry}</button>
        </div>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
        <DefibMap pins={named} targetId={target?.id ?? null} position={position} from={town} tiles={data?.tiles ?? null}
          text={{ label: d.mapLabel, you: d.you, centre: d.centre, pictures: d.mapPictures, failed: d.mapFailed }}
          onPick={pick} onReady={() => setMapReady(true)} />

        <div ref={card} className="scroll-mb-4 rounded-2xl bg-white p-5 shadow-sm" data-defib-target={target?.id ?? ""}>
          {!data && listState === "loading" && <p className="text-slate-700">{t.helpNear.loading}</p>}
          {data && !target && <p className="text-slate-800">{sorted.length ? d.pick : t.helpNear.defibNone}</p>}
          {target && (
            <>
              <div role="status">
                <p className="text-sm font-bold text-teal-700">{chosen && chosen !== sorted[0]?.id ? d.chosen : from ? d.nearest : d.chosen}</p>
                <h2 className="text-2xl text-sea-900">{target.title}</h2>
              </div>
              {away(target) && (
                <>
                  <p className="mt-1 text-2xl font-bold text-slate-900" data-defib-away>{away(target)}</p>
                  <p className="text-sm text-slate-700">{position ? d.straight : town && format(d.fromTown, { place: localName(town, locale) })}</p>
                </>
              )}
              {position && accuracy > POOR_ACCURACY_M && <p className="mt-2 text-sm font-semibold text-alert-700">{format(d.poor, { distance: distance(accuracy) })}</p>}
              <StillThere position={position} tracking={tracking === "on"} text={d.unmoved} />
              {(target.metres ?? 0) > FAR_M && <p className="mt-2 text-sm font-semibold text-alert-700">{d.far}</p>}
              {position && accuracy <= POOR_ACCURACY_M / 2 && (target.metres ?? Infinity) <= ARRIVED_M && (
                <p role="status" className="mt-2 rounded-xl bg-mint-100 p-3 font-semibold text-teal-700">{d.arrived}</p>
              )}
              <Where place={target} locale={locale} t={t} />
              <Directions place={target} d={d} />
              {chosen && from && chosen !== sorted[0]?.id && <button type="button" onClick={() => setChosen(null)} className={`mt-3 min-h-11 font-semibold ${link}`}>{d.backToNearest}</button>}
            </>
          )}
        </div>
      </div>

      <div className="rounded-2xl bg-white p-5 shadow-sm">
        <label className="block max-w-sm font-medium" htmlFor="defib-town">
          {t.helpNear.choose}
          <select id="defib-town" className={inputClass} value={town?.slug ?? ""} onChange={(e) => {
            stop();
            setChosen(null);
            setTown(towns.find((x) => x.slug === e.target.value) ?? null);
          }}>
            <option value="">{t.helpNear.select}</option>
            {towns.map((x) => <option key={x.slug} value={x.slug}>{localName(x, locale)}</option>)}
          </select>
        </label>
        {others.length > 0 && (
          <>
            <h2 className="mt-5 text-xl text-sea-900">{target ? d.others : d.all}</h2>
            <ul className="mt-1 divide-y divide-slate-100">
              {shown.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="text-sm">
                    <p className="font-semibold text-sea-900">{p.title}</p>
                    {inLanguage(p.details, "location", locale) && <p className="text-slate-700">{inLanguage(p.details, "location", locale)}</p>}
                    {away(p) && <p className="font-semibold text-slate-800">{away(p)}</p>}
                  </div>
                  <button type="button" onClick={() => pick(p.id)} aria-label={format(d.showNamed, { name: p.title })} className={`${plainButton} shrink-0 text-sm`}>{d.show}</button>
                </li>
              ))}
            </ul>
            {others.length > shown.length && (
              <button type="button" className={plainButton} onClick={() => setAll(true)}>{format(t.helpNear.showMore, { count: others.length - shown.length })}</button>
            )}
          </>
        )}
      </div>

      <div className="space-y-2 text-sm text-slate-700">
        <p className="font-semibold">{d.partial}</p>
        <p>{d.noSignal}</p>
        <p>{d.privacy}</p>
        <p className="flex flex-wrap gap-x-5 gap-y-2">
          <a className={link} href={DEFIB_FINDER_URL} target="_blank" rel="noopener noreferrer">{t.helpNear.defibFinder}</a>
          <Link className={link} href={href(locale, "local-help")}>{t.helpNear.title}</Link>
        </p>
      </div>
    </div>
  );
}

/** What the map says about finding it and getting to it. Unknown access hours are said, not left out. */
function Where({ place, locale, t }: Props & { place: HelpPlace }) {
  const info = place.details;
  const where = inLanguage(info, "location", locale);
  const allDay = /^(24\/7|00:00-24:00)$/.test(info.opening_hours ?? "");
  return (
    <div className="mt-3 space-y-1">
      {where && <p className="font-semibold text-slate-900">{where}</p>}
      {info.indoor && <p className="text-slate-700">{t.helpNear.indoors}</p>}
      {(info.opening_hours || !info.indoor) && <p className="text-slate-700">{allDay ? t.helpNear.allDay : (info.opening_hours ?? t.defibs.hoursUnknown)}</p>}
    </div>
  );
}

function Directions({ place, d }: { place: HelpPlace & { title: string }; d: Dictionary["defibs"] }) {
  // Only drawn once the list has loaded in the browser, so the device is known.
  const { userAgent, maxTouchPoints } = navigator;
  const out = { target: "_blank", rel: "noopener noreferrer" };
  return (
    <div className="mt-4 space-y-3">
      <a className={bigButton} href={navigateUrl(place, "walking", userAgent, maxTouchPoints)} {...out} aria-label={format(d.opensMaps, { action: d.walk, name: place.title })}>{d.walk}</a>
      <a className={`${plainButton} w-full`} href={navigateUrl(place, "driving", userAgent, maxTouchPoints)} {...out} aria-label={format(d.opensMaps, { action: d.drive, name: place.title })}>{d.drive}</a>
      {isIos(userAgent, maxTouchPoints) && <a className={`inline-block ${link}`} href={googleMapsUrl(place, "walking")} {...out}>{d.google}</a>}
    </div>
  );
}

/** Says when the phone last gave a position, if that was more than a minute ago. */
function StillThere({ position, tracking, text }: { position: { at: number } | null; tracking: boolean; text: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(tick);
  }, []);
  if (!position || !tracking || now - position.at < 60_000) return null;
  return <p className="mt-2 text-sm text-slate-700">{format(text, { time: clock(position.at) })}</p>;
}
