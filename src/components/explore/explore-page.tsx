"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { AreaNames, AreaShapes, AreaSpots } from "@/components/explore/area-map";
import { costText, SpotCard, spotName, spotPhoto } from "@/components/explore/spot-card";
import { PhotoCreditLine, PhotoImage } from "@/components/content-photo";
import { useMapBasics } from "@/components/live-map/hooks";
import { LiveFinder, type LiveItem } from "@/components/live-map/live-finder";
import { ViewToggle, type ListOrMap } from "@/components/live-map/view-toggle";
import { exploreAreas, mapFrame, mapShape, matchesShow, type ExploreArea, type ExploreShow, type ExploreSpot } from "@/lib/explore";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { placeSymbol } from "@/lib/places";
import { getSupabase } from "@/lib/supabase/client";

const shows = ["all", "gems", "free"] as const;
const noSpots: ExploreSpot[] = [];
const chip = (on: boolean) => `min-h-11 rounded-full px-4 py-2 font-semibold ring-1 ${on ? "bg-sea-900 text-white ring-sea-900" : "bg-white text-sea-900 ring-slate-300 hover:bg-sea-100"}`;

const toCard = (slug: string) => requestAnimationFrame(() => {
  const card = document.getElementById(`spot-${slug}`);
  card?.scrollIntoView({ block: "start" });
  card?.focus({ preventScroll: true });
});

/** Attractions and hidden gems: a map of areas to choose from, a card for each place, and live directions. */
export function ExplorePage({ locale, t }: { locale: Locale; t: Dictionary }) {
  const d = t.spots;
  const supabase = getSupabase();
  // A link can open an area (?area=heart), one place (?spot=penmon) or the live map (?view=map).
  const params = useSearchParams();
  const [linked] = useState(() => params.get("spot"));
  const [area, setArea] = useState<ExploreArea | null>(exploreAreas.find((a) => a === params.get("area")) ?? null);
  const [show, setShow] = useState<ExploreShow>(shows.find((s) => s === params.get("show")) ?? "all");
  const [view, setView] = useState<ListOrMap>(params.get("view") === "map" ? "map" : "list");
  const [spots, setSpots] = useState<ExploreSpot[] | null>(null);
  const [failed, setFailed] = useState(!supabase);
  const [active, setActive] = useState<string | null>(null);
  const [lit, setLit] = useState<ExploreArea | null>(null);
  const [goTo, setGoTo] = useState<string | null>(null);
  const top = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!supabase) return;
    let left = false;
    void supabase.rpc("explore_spots_list").then(({ data, error }) => {
      if (left) return;
      if (error || !Array.isArray(data)) return setFailed(true);
      const list = data as ExploreSpot[];
      setSpots(list);
      const spot = list.find((s) => s.slug === linked);
      if (spot) {
        setArea(spot.area);
        setActive(spot.slug);
        toCard(spot.slug);
      }
    });
    return () => { left = true; };
  }, [supabase, linked]);

  // The address follows what is on screen, so it can be shared.
  useEffect(() => {
    const url = new URL(window.location.href);
    const keep = (key: string, value: string | null) => (value ? url.searchParams.set(key, value) : url.searchParams.delete(key));
    keep("area", area);
    keep("show", show === "all" ? null : show);
    keep("view", view === "map" ? "map" : null);
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url);
  }, [area, show, view]);

  const matching = useMemo(() => (spots ?? noSpots).filter((s) => matchesShow(s, show)), [spots, show]);
  const shown = useMemo(() => matching.filter((s) => !area || s.area === area), [matching, area]);
  const pins = useMemo(() => shown.map((s) => ({ slug: s.slug, name: spotName(s, locale), lat: s.lat, lon: s.lon })), [shown, locale]);
  const current = area ? shown.find((s) => s.slug === active) ?? null : null;
  const count = (n: number) => (n === 1 ? d.countOne : format(d.count, { count: n }));

  const choose = (a: ExploreArea | null) => {
    setArea(a);
    setActive(null);
    setLit(null);
  };
  const go = (slug: string) => {
    setGoTo(slug);
    setView("map");
    requestAnimationFrame(() => top.current?.scrollIntoView({ block: "start" }));
  };

  return (
    <div ref={top} className="scroll-mt-20 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div role="group" aria-label={d.show} className="flex flex-wrap gap-2">
          {shows.map((s) => <button key={s} type="button" aria-pressed={show === s} onClick={() => setShow(s)} className={chip(show === s)} data-show={s}>{d.shows[s]}</button>)}
        </div>
        <ViewToggle view={view} onChange={(v) => { setGoTo(null); setView(v); }} t={t} />
      </div>

      {failed ? <p role="alert" className="text-slate-700">{d.failed}</p> : view === "map" ? (
        <LiveView key={goTo ?? ""} spots={spots && shown} goTo={goTo} locale={locale} t={t} />
      ) : (
        <>
          <section aria-labelledby="explore-map" className="grid gap-5 rounded-3xl bg-white p-3 shadow-sm sm:p-5 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
            <div className={mapFrame} style={mapShape} data-area-map={area ?? "all"}>
              <AreaShapes chosen={area} lit={lit} onChoose={choose} onLight={area ? undefined : setLit} />
              {area ? <AreaSpots key={area} area={area} spots={pins} active={active} onActive={setActive} /> : <AreaNames t={t} />}
            </div>
            <div className="min-w-0 px-1 pb-2 lg:px-0">
              <h2 id="explore-map" className="text-2xl text-sea-900">{area ? d.areas[area] : d.mapTitle}</h2>
              <p className="mt-1 text-slate-700">{area ? d.aboutArea[area] : d.mapHint}</p>
              {area ? (
                <>
                  {current ? <Preview s={current} t={t} locale={locale} /> : shown.length > 0 && <p className="mt-3 text-sm font-semibold text-sea-900">{d.areaHint}</p>}
                  <ol className="mt-3 space-y-0.5">
                    {shown.map((s, i) => (
                      <li key={s.slug}>
                        <button type="button" onClick={() => toCard(s.slug)} onPointerEnter={(e) => e.pointerType === "mouse" && setActive(s.slug)}
                          className={`flex min-h-11 w-full items-center gap-3 rounded-lg px-2 text-left font-semibold text-sea-900 hover:bg-sea-100 ${active === s.slug ? "bg-sea-100" : ""}`}>
                          <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-sea-900 text-sm font-bold text-white">{i + 1}</span>
                          <span className="min-w-0">{spotName(s, locale)}</span>
                        </button>
                      </li>
                    ))}
                  </ol>
                  <button type="button" onClick={() => choose(null)} className="mt-3 min-h-11 rounded-full border-2 border-teal-700 px-4 py-2 font-bold text-teal-700 hover:bg-teal-100" data-whole>{d.back}</button>
                </>
              ) : (
                <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
                  {exploreAreas.map((a) => (
                    <li key={a}>
                      <button type="button" onClick={() => choose(a)} data-area={a} onPointerEnter={(e) => e.pointerType === "mouse" && setLit(a)} onPointerLeave={() => setLit(null)}
                        className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl px-4 py-2 text-left ring-1 ring-slate-200 hover:bg-sea-100">
                        <span className="font-bold text-sea-900">{d.areas[a]}</span>
                        {spots && <span className="shrink-0 text-sm text-slate-600">{count(matching.filter((s) => s.area === a).length)}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <section aria-labelledby="explore-places">
            <h2 id="explore-places" className="text-3xl text-sea-900">{area ? d.areas[area] : d.whole}</h2>
            <p role="status" className="mt-1 text-slate-600">{spots === null ? d.loading : shown.length === 0 ? d.none : count(shown.length)}</p>
            {shown.length > 0 && (
              <>
                <p className="mt-1 text-sm text-slate-600">{d.prices}</p>
                <ul className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {shown.map((s, i) => <SpotCard key={s.slug} s={s} number={area ? i + 1 : null} t={t} locale={locale} onGo={go} />)}
                </ul>
              </>
            )}
          </section>
          <p className="text-xs text-slate-600">{d.boundaries}</p>
        </>
      )}
    </div>
  );
}

/** The place whose marker is pointed at or tapped. */
function Preview({ s, t, locale }: { s: ExploreSpot; t: Dictionary; locale: Locale }) {
  const { photo, label } = spotPhoto(s.slug, t, locale);
  return (
    <div className="mt-3 rounded-xl bg-sea-50 p-3 ring-1 ring-sea-100" data-preview={s.slug}>
      <div className="flex gap-3" role="status">
        <span className="relative block h-24 w-28 shrink-0 overflow-hidden rounded-lg bg-sea-100"><PhotoImage photo={photo} alt="" sizes="7rem" /></span>
        <div className="min-w-0">
          <p className="font-bold leading-snug text-sea-900">{spotName(s, locale)}</p>
          <p className="mt-0.5 text-sm text-slate-700">{t.spots.entry}: {costText(s.entry, t, locale)}</p>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <button type="button" onClick={() => toCard(s.slug)} className="min-h-11 rounded-full bg-teal-700 px-5 py-2 font-bold text-white hover:bg-sea-900" data-see>{t.spots.see}</button>
        <span className="min-w-0 text-[11px] text-slate-500">{label && <>{label}. </>}<PhotoCreditLine photo={photo} t={t} /></span>
      </div>
    </div>
  );
}

function LiveView({ spots, goTo, locale, t }: { spots: ExploreSpot[] | null; goTo: string | null; locale: Locale; t: Dictionary }) {
  const { towns, tiles } = useMapBasics();
  const d = t.spots;
  const items = useMemo(() => spots && spots.map((s): LiveItem => ({
    id: s.slug, lat: s.lat, lon: s.lon, marker: placeSymbol[s.type], title: spotName(s, locale),
    sub: [t.places.type[s.type], d.areas[s.area]].join(" · "),
    details: (
      <div className="text-slate-700">
        <p>{d.entry}: {costText(s.entry, t, locale)}</p>
        <p>{d.parking}: {costText(s.parking, t, locale)}</p>
      </div>
    ),
    ...(s.destination ? { destination: s.destination } : {}),
  })), [spots, locale, t, d]);
  return <LiveFinder locale={locale} t={t} items={items} towns={towns} tiles={tiles} goTo={goTo} text={{ none: d.none }} />;
}
