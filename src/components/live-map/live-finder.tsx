"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { inputClass } from "@/components/auth/field";
import { useTracking, type Position } from "@/components/live-map/hooks";
import { LiveMap, type Pin } from "@/components/live-map/live-map";
import { localName } from "@/components/marketplace/shared";
import { formatKm } from "@/lib/community";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { isIos } from "@/lib/install";
import {
  ARRIVED_M, closestTown, directionTo, followNearest, googleMapsUrl, navigateUrl, POOR_ACCURACY_M, type Destination, type Tiles, type Town, type TravelMode,
} from "@/lib/live-map";
import { metresBetween } from "@/lib/local-help";
import { clockTime } from "@/lib/travel";

export interface LiveItem extends Pin, Destination {
  /** A line under the name, in the card and the list. */
  sub?: string | null;
  details?: ReactNode;
  /** The place's own page on this site. */
  page?: { href: string; label: string };
  /** The position is only a postcode's, so it can't say the reader has arrived. */
  approx?: boolean;
}
type Listed = LiveItem & { metres: number | null };

interface Props {
  locale: Locale;
  t: Dictionary;
  /** Null until the list has loaded. */
  items: LiveItem[] | null;
  towns: Town[];
  tiles: Tiles | null;
  /** Wording for this list, where the general wording doesn't fit. */
  text?: Partial<Record<"start" | "label" | "nearest" | "others" | "all" | "pick" | "none" | "arrived", string>>;
  /** Walking stays the first choice however far it is. */
  alwaysWalk?: boolean;
  /** A warning when the place is further than this. */
  far?: { metres: number; text: string };
  /** Shown under the location button. */
  notice?: ReactNode;
  onMapReady?: () => void;
  /** Opens on the way to this place, following the reader straight away. */
  goTo?: string | null;
}

const SHOWN = 5;
const MORE = 20;
/** Further than this, driving is offered first. */
const WALK_M = 2_000;
/** This close to the middle of a town or village, the reader is simply there. */
const IN_TOWN_M = 300;
const link = "text-teal-700 underline";
const bigButton = "inline-flex min-h-14 w-full items-center justify-center rounded-full bg-teal-700 px-6 py-3 text-lg font-bold text-white hover:bg-sea-900";
export const plainButton = "inline-flex min-h-11 items-center justify-center rounded-full border-2 border-teal-700 px-4 py-2 font-bold text-teal-700 hover:bg-teal-100";
const away = { target: "_blank", rel: "noopener noreferrer" };

const clock = (at: number) => clockTime(new Date(at).toISOString());

/** A live map of places: the reader's moving position, the nearest place and the way there, then the rest, nearest first. */
export function LiveFinder({ locale, t, items, towns, tiles, text, alwaysWalk, far, notice, onMapReady, goTo = null }: Props) {
  const d = t.liveMap;
  const words = { ...d, ...text };
  const { state: tracking, position, start, stop } = useTracking();
  const [town, setTown] = useState<Town | null>(null);
  const [chosen, setChosen] = useState<string | null>(goTo);
  const [nearest, setNearest] = useState<string | null>(null);
  /** Places passed over with "Next nearest". */
  const [passed, setPassed] = useState<ReadonlySet<string>>(new Set());
  const [view, setView] = useState(0);
  const [count, setCount] = useState(SHOWN);
  const card = useRef<HTMLDivElement>(null);

  const distance = useCallback((m: number) =>
    m < 1000 ? format(d.metres, { n: Math.max(10, Math.round(m / 10) * 10) }) : format(d.km, { n: formatKm(m, locale) }), [d, locale]);

  const townList = useMemo(() => [...towns].sort((a, b) => localName(a, locale).localeCompare(localName(b, locale), locale)), [towns, locale]);
  // The reader has just asked for directions, so this is the moment to ask for their location.
  useEffect(() => { if (goTo) start(); }, [goTo, start]);

  const from = position ?? town;
  const sorted: Listed[] = useMemo(() => (items ?? [])
    .map((p) => ({ ...p, metres: from ? metresBetween(from, p) : null }))
    .sort((a, b) => (a.metres ?? 0) - (b.metres ?? 0) || a.title.localeCompare(b.title, locale)), [items, from, locale]);
  const ahead = useMemo(() => sorted.filter((p) => !passed.has(p.id)), [sorted, passed]);

  const accuracy = position?.accuracy ?? 0;
  useEffect(() => setNearest((id) => followNearest(id, ahead, accuracy)), [ahead, accuracy]);
  const target = sorted.find((p) => p.id === chosen) ?? sorted.find((p) => p.id === nearest) ?? null;
  const picked = target !== null && target.id === chosen;
  const others = sorted.filter((p) => p !== target);
  const shown = others.slice(0, count);
  const isNearest = target !== null && (picked ? target.id === sorted[0]?.id : passed.size === 0);
  const heading = !from ? d.chosen : isNearest ? words.nearest : picked ? d.chosen : d.next;

  const show = () => requestAnimationFrame(() => card.current?.scrollIntoView({ block: "nearest" }));
  const pick = useCallback((id: string) => {
    setChosen(id);
    show();
  }, []);
  const showOnMap = (id: string) => {
    pick(id);
    setView((v) => v + 1);
  };
  const reset = () => {
    setChosen(null);
    setPassed(new Set());
    setView((v) => v + 1);
  };
  const next = () => {
    if (!target) return;
    setPassed((old) => new Set([...old, target.id]));
    setChosen(null);
    setView((v) => v + 1);
    show();
  };
  const awayFrom = (p: Listed) => from && p.metres !== null && format(d.away, { distance: distance(p.metres), direction: d.directions[directionTo(from, p)] });

  const near = useMemo(() => (position ? closestTown(position, towns) : null), [position, towns]);
  const here = near && (near.metres <= IN_TOWN_M
    ? format(d.hereAt, { place: localName(near.town, locale) })
    : format(d.hereNear, { distance: distance(near.metres), place: localName(near.town, locale) }));

  const watching = tracking === "finding" || tracking === "on" || tracking === "lost";
  const problem = tracking === "denied" ? d.denied
    : tracking === "unsupported" ? d.unsupported
      : tracking === "lost" ? (position ? format(d.lost, { time: clock(position.at) }) : d.notFound) : null;
  const modes: TravelMode[] = alwaysWalk || (target?.metres ?? 0) <= WALK_M ? ["walking", "driving"] : ["driving", "walking"];
  const way = { walking: d.walk, driving: d.drive };

  return (
    <div className="space-y-4">
      {watching ? (
        <div>
          {/* On a phone the details sit below the map, so the distance and the way there are repeated here. */}
          {target && awayFrom(target) && (
            <div className="flex items-center justify-between gap-3 lg:hidden">
              <p className="min-w-0 text-xl font-bold leading-tight text-slate-900">
                {awayFrom(target)}
                <span className="block text-base font-semibold text-sea-900">{target.title}</span>
              </p>
              {position && (
                <a href={navigateUrl(target, modes[0], navigator.userAgent, navigator.maxTouchPoints)} {...away}
                  aria-label={format(d.opensMaps, { action: way[modes[0]], name: target.title })}
                  className="inline-flex min-h-14 shrink-0 items-center rounded-full bg-teal-700 px-5 text-lg font-bold text-white hover:bg-sea-900">{way[modes[0]]}</a>
              )}
            </div>
          )}
          {here && <p className="mt-2 font-semibold text-blue-700" data-here>{here}</p>}
          <p className="flex flex-wrap items-center gap-x-3">
            <span role="status" className="text-sea-900">{tracking === "finding" ? d.finding : tracking === "on" ? d.tracking : ""}</span>
            <button type="button" onClick={stop} className={`min-h-11 font-semibold ${link}`}>{d.stop}</button>
          </p>
        </div>
      ) : (
        <div>
          <button type="button" onClick={() => { setTown(null); reset(); start(); }} className={bigButton}>{words.start}</button>
          <p className="mt-1 text-center text-sm text-slate-700">{d.startHint}</p>
        </div>
      )}
      {problem && <p role="alert" className="rounded-xl bg-alert-100 p-3 font-semibold text-alert-700">{problem}</p>}
      {notice}

      <div className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
        <LiveMap pins={items ?? none} targetId={target?.id ?? null} position={position} from={town} tiles={tiles} view={view}
          text={{ label: words.label, you: d.you, centre: d.centre, pictures: d.mapPictures, failed: d.mapFailed }}
          onPick={pick} onReady={() => onMapReady?.()} />

        <div ref={card} className="scroll-mb-4 rounded-2xl bg-white p-5 shadow-sm" data-live-target={target?.id ?? ""}>
          {!items && <p className="text-slate-700">{d.loading}</p>}
          {items && !target && <p className="text-slate-800">{sorted.length ? words.pick : words.none}</p>}
          {target && (
            <>
              <div role="status">
                <p className="text-sm font-bold text-teal-700">{heading}</p>
                <h2 className="text-2xl text-sea-900">{target.title}</h2>
              </div>
              {target.sub && <p className="text-slate-700">{target.sub}</p>}
              {awayFrom(target) && (
                <>
                  <p className="mt-1 text-2xl font-bold text-slate-900" data-live-away>{awayFrom(target)}</p>
                  <p className="text-sm text-slate-700">{position ? d.straight : town && format(d.fromTown, { place: localName(town, locale) })}</p>
                </>
              )}
              {position && accuracy > POOR_ACCURACY_M && <p className="mt-2 text-sm font-semibold text-alert-700">{format(d.poor, { distance: distance(accuracy) })}</p>}
              <StillThere position={position} tracking={tracking === "on"} text={d.unmoved} />
              {far && (target.metres ?? 0) > far.metres && <p className="mt-2 text-sm font-semibold text-alert-700">{far.text}</p>}
              {position && !target.approx && accuracy <= POOR_ACCURACY_M / 2 && (target.metres ?? Infinity) <= ARRIVED_M && (
                <p role="status" className="mt-2 rounded-xl bg-mint-100 p-3 font-semibold text-teal-700">{words.arrived}</p>
              )}
              {target.details && <div className="mt-3 space-y-1">{target.details}</div>}
              {target.approx && <p className="mt-2 text-sm text-slate-700">{d.approx}</p>}
              {target.page && <Link href={target.page.href} className={`mt-2 inline-block font-semibold ${link}`}>{target.page.label}<span className="sr-only">: {target.title}</span></Link>}
              <Directions place={target} modes={modes} d={d} />
              <div className="mt-3 flex flex-wrap items-center gap-x-5">
                {from && ahead.some((p) => p !== target) && <button type="button" onClick={next} className={`min-h-11 font-semibold ${link}`}>{d.next}</button>}
                {from && !isNearest && <button type="button" onClick={reset} className={`min-h-11 font-semibold ${link}`}>{d.backToNearest}</button>}
              </div>
            </>
          )}
        </div>
      </div>

      <div className="rounded-2xl bg-white p-5 shadow-sm">
        <label className="block max-w-sm font-medium" htmlFor="live-town">
          {t.helpNear.choose}
          <select id="live-town" className={inputClass} value={town?.slug ?? ""} onChange={(e) => {
            stop();
            reset();
            setTown(townList.find((x) => x.slug === e.target.value) ?? null);
          }}>
            <option value="">{t.helpNear.select}</option>
            {townList.map((x) => <option key={x.slug} value={x.slug}>{localName(x, locale)}</option>)}
          </select>
        </label>
        {others.length > 0 && (
          <>
            <h2 className="mt-5 text-xl text-sea-900">{from ? words.others : words.all}</h2>
            <ul className="mt-1 divide-y divide-slate-100" data-live-list>
              {shown.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0 text-sm">
                    <p className="font-semibold text-sea-900">{p.page ? <Link href={p.page.href} className="hover:underline">{p.title}</Link> : p.title}</p>
                    {p.sub && <p className="text-slate-700">{p.sub}</p>}
                    {awayFrom(p) && <p className="font-semibold text-slate-800">{awayFrom(p)}</p>}
                  </div>
                  <button type="button" onClick={() => showOnMap(p.id)} aria-label={format(d.showNamed, { name: p.title })} className={`${plainButton} shrink-0 text-sm`}>{d.show}</button>
                </li>
              ))}
            </ul>
            {others.length > shown.length && (
              <button type="button" className={plainButton} onClick={() => setCount(count + MORE)}>{format(t.helpNear.showMore, { count: Math.min(MORE, others.length - shown.length) })}</button>
            )}
          </>
        )}
      </div>
      <p className="text-sm text-slate-700">{d.privacy}</p>
    </div>
  );
}

const none: LiveItem[] = [];

function Directions({ place, modes, d }: { place: LiveItem; modes: TravelMode[]; d: Dictionary["liveMap"] }) {
  // Only drawn once the list has loaded in the browser, so the device is known.
  const { userAgent, maxTouchPoints } = navigator;
  return (
    <div className="mt-4 space-y-3">
      {modes.map((mode, i) => {
        const action = mode === "walking" ? d.walk : d.drive;
        return (
          <a key={mode} className={i === 0 ? bigButton : `${plainButton} w-full`} href={navigateUrl(place, mode, userAgent, maxTouchPoints)} {...away}
            aria-label={format(d.opensMaps, { action, name: place.title })}>{action}</a>
        );
      })}
      {isIos(userAgent, maxTouchPoints) && <a className={`inline-block ${link}`} href={googleMapsUrl(place, modes[0])} {...away}>{d.google}</a>}
    </div>
  );
}

/** Says when the phone last gave a position, if that was more than a minute ago. */
function StillThere({ position, tracking, text }: { position: Position | null; tracking: boolean; text: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(tick);
  }, []);
  if (!position || !tracking || now - position.at < 60_000) return null;
  return <p className="mt-2 text-sm text-slate-700">{format(text, { time: clock(position.at) })}</p>;
}
