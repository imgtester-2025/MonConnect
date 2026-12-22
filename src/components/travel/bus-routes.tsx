"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { inputClass } from "@/components/auth/field";
import { formatDay } from "@/components/marketplace/shared";
import { findRoutes, loadRoutes, loadStopRoutes, placeName, type PlaceName, type RouteIndex, type RouteSummary } from "@/lib/bus-routes";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";

/** "Bangor to Amlwch", or "Llangefni circular" when a route ends where it starts. */
export function endsLabel(r: { from: PlaceName; to: PlaceName }, t: Dictionary, locale: Locale): string {
  const from = placeName(r.from, locale);
  return r.from.en === r.to.en ? format(t.travel.routes.circular, { from }) : format(t.travel.routes.between, { from, to: placeName(r.to, locale) });
}

function RouteLink({ r, stop, locale, t }: { r: RouteSummary; stop?: string; locale: Locale; t: Dictionary }) {
  const tr = t.travel.routes;
  const detail = r.via.length ? format(tr.via, { places: r.via.map((p) => placeName(p, locale)).join(", ") })
    : r.past.length ? format(tr.past, { places: r.past.join(", ") }) : null;
  return (
    <Link href={`${href(locale, "bus-route")}?id=${r.id}${stop ? `&stop=${stop}` : ""}`} data-route={r.id}
      className="flex h-full gap-3 rounded-lg p-3 ring-1 ring-slate-200 hover:ring-teal-600 focus-visible:ring-2 focus-visible:ring-teal-600">
      <span className="bus-marker bus-live mt-0.5 shrink-0">{r.line}</span>
      <span className="min-w-0">
        <span className="block font-semibold text-sea-900">{endsLabel(r, t, locale)}</span>
        {detail && <span className="block text-sm text-slate-600">{detail}</span>}
        <span className="block text-sm text-slate-600">{r.operator}</span>
      </span>
    </Link>
  );
}

/** Every bus route that calls on the island. */
export function BusRouteList({ locale, t }: { locale: Locale; t: Dictionary }) {
  const tr = t.travel.routes;
  const [index, setIndex] = useState<RouteIndex | null | undefined>(undefined);
  const [query, setQuery] = useState("");
  useEffect(() => { loadRoutes().then(setIndex, () => setIndex(null)); }, []);
  const found = index ? findRoutes(index.routes, query) : [];
  return (
    <section id="routes" className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:p-6" aria-labelledby="routes-heading">
      <h2 id="routes-heading" className="text-xl font-bold text-sea-900">{tr.title}</h2>
      <p className="mt-1 text-sm text-slate-600">{tr.intro}</p>
      {index === undefined ? <p className="mt-3 text-slate-600">{t.travel.loading}</p> : index === null ? (
        <p className="mt-3 rounded-lg bg-slate-100 p-3 text-slate-700" data-routes="failed">{tr.failed}</p>
      ) : (
        <>
          <label className="mt-3 block text-sm font-medium" htmlFor="br-q">
            {tr.find}
            <input id="br-q" type="search" className={inputClass} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tr.findHint} autoComplete="off" />
          </label>
          {found.length === 0 ? <p className="mt-3 text-slate-700">{tr.none}</p> : (
            <ul className="mt-3 grid gap-2 sm:grid-cols-2">{found.map((r) => <li key={r.id}><RouteLink r={r} locale={locale} t={t} /></li>)}</ul>
          )}
          <p className="mt-3 text-xs text-slate-500">{format(tr.source, { date: formatDay(index.published, locale) })}</p>
        </>
      )}
    </section>
  );
}

/** The routes that call at one stop. Nothing is shown when none do, or when they can't be loaded. */
export function StopRoutes({ code, locale, t }: { code: string; locale: Locale; t: Dictionary }) {
  const [routes, setRoutes] = useState<RouteSummary[]>([]);
  useEffect(() => {
    setRoutes([]);
    Promise.all([loadRoutes(), loadStopRoutes()]).then(([index, stops]) => {
      const ids = stops?.[code] ?? [];
      setRoutes((index?.routes ?? []).filter((r) => ids.includes(r.id)));
    }, () => {});
  }, [code]);
  if (routes.length === 0) return null;
  return (
    <section className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-slate-200" aria-labelledby="stop-routes" data-stop-routes>
      <h2 id="stop-routes" className="text-lg font-bold text-sea-900">{t.travel.routes.atStop}</h2>
      <ul className="mt-2 grid gap-2 sm:grid-cols-2">{routes.map((r) => <li key={r.id}><RouteLink r={r} stop={code} locale={locale} t={t} /></li>)}</ul>
    </section>
  );
}
