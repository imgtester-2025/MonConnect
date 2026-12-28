"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { inputClass } from "@/components/auth/field";
import { ServiceMap } from "@/components/community/service-map";
import { ViewToggle, type ListOrMap } from "@/components/live-map/view-toggle";
import { formatDay, localName } from "@/components/marketplace/shared";
import { formatKm } from "@/lib/community";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import {
  currentNotice, DEFIB_FINDER_URL, directionsUrl, helpKinds, helpPlaces, helpTopics, inLanguage, nearestWithin, sortPlaces, telLink,
  type HelpKind, type HelpLine, type HelpPlace, type HelpPlaceRow, type Spot,
} from "@/lib/local-help";
import { href } from "@/lib/routes";
import { byName } from "@/lib/sort";
import { getSupabase } from "@/lib/supabase/client";
import { pointFromHex } from "@/lib/weather";

type Props = { locale: Locale; t: Dictionary };
const card = "rounded-xl bg-white p-5 shadow-sm";
const link = "text-teal-700 underline";
const callButton = "inline-flex min-h-11 items-center rounded-full bg-teal-700 px-4 py-2 font-bold text-white hover:bg-sea-900";
const plainButton = "inline-flex min-h-11 items-center rounded-full border-2 border-teal-700 px-4 py-2 text-sm font-bold text-teal-700 hover:bg-teal-100";
const SHOWN = 5;

export function LocalHelp({ locale, t }: Props) {
  const h = t.helpNear;
  // Written into the page, so these numbers show offline or if the database can't be reached.
  const urgent = [["999", h.urgent.emergency], ["116 123", h.urgent.samaritans], ["111", h.urgent.nhs]] as const;
  return (
    <div className="space-y-10">
      <section aria-labelledby="urgent" className="rounded-2xl border-l-8 border-alert-700 bg-white p-5 shadow-sm">
        <h2 id="urgent" className="text-2xl text-sea-900">{h.urgentTitle}</h2>
        <ul className="mt-3 grid gap-4 md:grid-cols-3">
          {urgent.map(([number, what]) => (
            <li key={number}>
              <a href={telLink(number)} className="font-display text-3xl font-semibold text-alert-700 underline">{number}</a>
              <p className="text-sm text-slate-700">{what}</p>
            </li>
          ))}
        </ul>
        <Link href={href(locale, "defibrillators")} className={`mt-4 ${callButton}`}>{t.defibs.title}</Link>
      </section>
      <nav aria-label={h.jumpTo}>
        <ul className="flex flex-wrap gap-2">
          <li><a href="#near" className={callButton}>{h.nearTitle}</a></li>
          {helpTopics.map((topic) => <li key={topic}><a href={`#topic-${topic}`} className={plainButton}>{h.topics[topic]}</a></li>)}
        </ul>
      </nav>
      <HelpLines locale={locale} t={t} />
      <NearYou locale={locale} t={t} />
      <p className="text-sm text-slate-600">{h.disclaimer}</p>
      <Link href={href(locale, "communities")} className={`inline-block font-semibold ${link}`}>← {h.backToCommunities}</Link>
    </div>
  );
}

function NoticeText({ text }: { text: string | null }) {
  return text && <p className="mt-2 rounded-md bg-sand-100 p-2 text-sm font-semibold text-sea-900">{text}</p>;
}

function HelpLines({ locale, t }: Props) {
  const supabase = getSupabase();
  const h = t.helpNear;
  const [lines, setLines] = useState<HelpLine[] | null | "failed">(supabase ? null : "failed");

  useEffect(() => {
    if (!supabase) return;
    void supabase.from("help_lines")
      .select("slug, topic, name_en, name_cy, about_en, about_cy, telephone, text_number, hours_en, hours_cy, website, source_url, notice_en, notice_cy, notice_until, checked_at")
      .eq("active", true).order("sort_order")
      .then(({ data, error }) => setLines(error || !data ? "failed" : (data as HelpLine[])));
  }, [supabase]);

  return (
    <section aria-labelledby="by-phone">
      <h2 id="by-phone" className="text-3xl text-sea-900">{h.phoneTitle}</h2>
      {lines === null && <p className="mt-2 text-slate-600">{h.loading}</p>}
      {lines === "failed" && <p role="alert" className="mt-2 text-slate-700">{h.linesUnavailable}</p>}
      {Array.isArray(lines) && helpTopics.map((topic) => {
        const rows = lines.filter((l) => l.topic === topic);
        return rows.length > 0 && (
          <div key={topic} id={`topic-${topic}`} className="mt-5 scroll-mt-32">
            <h3 className="text-xl font-semibold text-sea-900">{h.topics[topic]}</h3>
            <ul className="mt-2 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {rows.map((l) => {
                const hours = inLanguage(l, "hours", locale);
                return (
                  <li key={l.slug} className={`flex flex-col ${card}`} data-line={l.slug}>
                    <h4 className="font-semibold text-sea-900">{localName(l, locale)}</h4>
                    <p className="mt-1 text-sm text-slate-700">{inLanguage(l, "about", locale)}</p>
                    {hours && <p className="mt-1 text-sm font-semibold text-slate-800">{hours}</p>}
                    <NoticeText text={currentNotice(l, locale)} />
                    <div className="mt-3 flex flex-wrap items-center gap-3">
                      {l.telephone && <a className={callButton} href={telLink(l.telephone)}>{l.telephone}</a>}
                      {l.text_number && <a className={plainButton} href={`sms:${l.text_number.replace(/ /g, "")}`}>{format(h.text, { number: l.text_number })}</a>}
                      {l.website && <a className={l.telephone ? `text-sm ${link}` : plainButton} href={l.website} target="_blank" rel="noopener noreferrer">{h.website}</a>}
                    </div>
                    <p className="mt-auto pt-3 text-xs text-slate-500">
                      <a className="underline" href={l.source_url} target="_blank" rel="noopener noreferrer">{format(h.checkedAt, { date: formatDay(l.checked_at, locale) })}</a>
                    </p>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </section>
  );
}

interface Town extends Spot {
  slug: string;
  name_en: string;
  name_cy: string;
}

function NearYou({ locale, t }: Props) {
  const supabase = getSupabase();
  const h = t.helpNear;
  const [places, setPlaces] = useState<HelpPlace[] | null | "failed">(supabase ? null : "failed");
  const [towns, setTowns] = useState<Town[]>([]);
  const [from, setFrom] = useState<{ spot: Spot; town: Town | null } | null>(null);
  const [state, setState] = useState<"idle" | "finding" | "denied" | "failed">("idle");
  const [view, setView] = useState<ListOrMap>("list");

  useEffect(() => {
    if (!supabase) return;
    void supabase.from("community_services")
      .select("id, kind, name, name_cy, address, postcode, telephone, website, details, source, source_url, checked_at, point")
      .in("kind", [...helpKinds]).eq("active", true).not("point", "is", null)
      .then(({ data, error }) => setPlaces(error || !data ? "failed" : helpPlaces(data as unknown as HelpPlaceRow[])));
    void supabase.from("locations").select("slug, name_en, name_cy, point").in("kind", ["town", "village"])
      .eq("on_anglesey", true).eq("active", true).order(locale === "cy" ? "name_cy" : "name_en")
      .then(({ data }) => setTowns(((data ?? []) as (Omit<Town, "lat" | "lon"> & { point: string | null })[]).flatMap(({ point, ...p }) => {
        const at = pointFromHex(point);
        return at ? [{ ...p, ...at }] : [];
      })));
  }, [supabase, locale]);

  const locate = () => {
    if (!("geolocation" in navigator)) return setState("failed");
    setState("finding");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setFrom({ spot: { lat: coords.latitude, lon: coords.longitude }, town: null });
        setState("idle");
      },
      (e) => setState(e.code === e.PERMISSION_DENIED ? "denied" : "failed"),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
  };

  const sorted = useMemo(() => (Array.isArray(places) ? sortPlaces(places, from?.spot ?? null) : []), [places, from]);

  const top = (
    <>
      <h2 id="near-you" className="text-3xl text-sea-900">{h.nearTitle}</h2>
      <div className="my-3"><ViewToggle view={view} onChange={setView} t={t} /></div>
    </>
  );
  if (view === "map") return <section aria-labelledby="near-you" id="near" className="scroll-mt-32">{top}<ServiceMap locale={locale} t={t} /></section>;
  return (
    <section aria-labelledby="near-you" id="near" className="scroll-mt-32">
      {top}
      <div className={`mt-3 ${card}`}>
        <p className="text-sm text-slate-700">{h.nearIntro}</p>
        <div className="mt-3 flex flex-wrap items-end gap-4">
          <button type="button" onClick={locate} disabled={state === "finding"} className={`${callButton} disabled:opacity-60`}>
            {state === "finding" ? h.finding : h.useLocation}
          </button>
          <label className="text-sm font-medium" htmlFor="help-town">
            {h.choose}
            <select id="help-town" className={inputClass} value={from?.town?.slug ?? ""} onChange={(e) => {
              const town = towns.find((x) => x.slug === e.target.value);
              setState("idle");
              setFrom(town ? { spot: town, town } : null);
            }}>
              <option value="">{h.select}</option>
              {byName(towns, locale).map((x) => <option key={x.slug} value={x.slug}>{localName(x, locale)}</option>)}
            </select>
          </label>
        </div>
        {(state === "denied" || state === "failed") && <p role="alert" className="mt-2 text-sm font-semibold text-alert-700">{h[state]}</p>}
        <p role="status" className="mt-2 text-sm text-slate-600">
          {from && (from.town ? format(h.sortedPlace, { place: localName(from.town, locale) }) : h.sortedGps)}
        </p>
      </div>
      {places === null && <p className="mt-3 text-slate-600">{h.loading}</p>}
      {places === "failed" && <p role="alert" className="mt-3 text-slate-700">{h.unavailable}</p>}
      <div className="mt-5 grid items-start gap-5 lg:grid-cols-2">
        {helpKinds.map((kind) => {
          const rows = sorted.filter((p) => p.kind === kind);
          // The defibrillator advice always shows, whatever the list holds.
          if (kind !== "defibrillator" && !Array.isArray(places)) return null;
          return <KindList key={kind} kind={kind} rows={rows} towns={towns} loaded={Array.isArray(places)} locale={locale} t={t} />;
        })}
      </div>
    </section>
  );
}

function KindList({ kind, rows, towns, loaded, locale, t }: Props & { kind: HelpKind; towns: Town[]; rows: ReturnType<typeof sortPlaces>; loaded: boolean }) {
  const h = t.helpNear;
  const [all, setAll] = useState(false);
  const defib = kind === "defibrillator";
  // Defibrillators have no name of their own, so each is titled with the closest town or village.
  const near = (p: Spot) => {
    const town = defib ? nearestWithin(p, towns, 5_000) : null;
    return town && localName(town, locale);
  };
  const shown = all ? rows : rows.slice(0, SHOWN);
  return (
    <section className={card} aria-labelledby={`kind-${kind}`} data-help-kind={kind}>
      <h3 id={`kind-${kind}`} className="text-xl font-semibold text-sea-900">{h.kinds[kind]}</h3>
      {defib && <DefibAdvice locale={locale} t={t} listed={rows.length > 0} />}
      {loaded && rows.length === 0 && <p className="mt-2 text-sm text-slate-600">{defib ? h.defibNone : h.none}</p>}
      <ul className="mt-2 divide-y divide-slate-100">
        {shown.map((p) => <li key={p.id} className="py-3"><HelpPlaceEntry place={p} metres={p.metres} near={near(p)} locale={locale} t={t} /></li>)}
      </ul>
      {rows.length > shown.length && (
        <button type="button" className={plainButton} onClick={() => setAll(true)}>{format(h.showMore, { count: rows.length - shown.length })}</button>
      )}
    </section>
  );
}

export function DefibAdvice({ locale, t, listed }: Props & { listed: boolean }) {
  const h = t.helpNear;
  return (
    <div className="mt-2 space-y-2 text-sm">
      <p className="rounded-md bg-alert-100 p-2 font-semibold text-alert-700">{h.defibFirst}</p>
      <Link className={callButton} href={href(locale, "defibrillators")}>{t.defibs.openMap}</Link>
      {listed && <p className="text-slate-700">{h.defibPartial}</p>}
      <a className={`inline-block ${link}`} href={DEFIB_FINDER_URL} target="_blank" rel="noopener noreferrer">{h.defibFinder}</a>
    </div>
  );
}

type Entry = Omit<HelpPlace, "id" | "kind"> & { kind: string };

/** One food bank, advice office, defibrillator or health service, with directions. */
export function HelpPlaceEntry({ place: p, metres, near, locale, t }: Props & { place: Entry; metres: number | null; near?: string | null }) {
  const h = t.helpNear;
  const own = locale === "cy" && p.name_cy ? p.name_cy : p.name;
  const name = near ? format(h.placeNear, { name: own, place: near }) : own;
  return (
    <div className="text-sm">
      <p className="flex items-baseline justify-between gap-3">
        <span className="font-semibold text-sea-900">{name}</span>
        {metres !== null && <span className="shrink-0 font-semibold text-slate-700">{format(h.kmAway, { km: formatKm(metres, locale) })}</span>}
      </p>
      <HelpPlaceFacts place={p} locale={locale} t={t}>
        <a className={plainButton} href={directionsUrl(p)} target="_blank" rel="noopener noreferrer" aria-label={format(h.directionsTo, { name })}>{h.directions}</a>
      </HelpPlaceFacts>
    </div>
  );
}

/** Everything known about one of them, under its name. `children` goes beside its telephone and website. */
export function HelpPlaceFacts({ place: p, locale, t, children }: Props & { place: Entry; children?: ReactNode }) {
  const h = t.helpNear;
  const d = p.details;
  const allDay = /^(24\/7|00:00-24:00)$/.test(d.opening_hours ?? "");
  const hours = inLanguage(d, "hours", locale) ?? (allDay ? h.allDay : null);
  const note = inLanguage(d, "note", locale);
  const where = p.kind === "defibrillator" ? inLanguage(d, "location", locale) : null;
  return (
    <>
      {where && <p className="text-slate-600">{where}</p>}
      {(p.address || p.postcode) && <p className="text-slate-600">{[p.address, p.postcode].filter(Boolean).join(", ")}</p>}
      {note && <p className="mt-1 text-slate-700">{note}</p>}
      {(hours || d.opening_hours) && <p className="mt-1 font-semibold text-slate-800">{hours ?? d.opening_hours}</p>}
      {p.kind === "defibrillator" && d.indoor && <p className="text-slate-600">{h.indoors}</p>}
      <NoticeText text={currentNotice(d, locale)} />
      <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        {children}
        {p.telephone && <a className={`font-semibold ${link}`} href={telLink(p.telephone)}>{p.telephone}</a>}
        {p.website && <a className={link} href={p.website} target="_blank" rel="noopener noreferrer">{h.website}</a>}
      </p>
      <p className="mt-1 text-xs text-slate-500">
        {p.source === "manual" && p.source_url
          ? <a className="underline" href={p.source_url} target="_blank" rel="noopener noreferrer">{format(h.checkedAt, { date: formatDay(p.checked_at, locale) })}</a>
          : p.source_url && <a className="underline" href={p.source_url} target="_blank" rel="noopener noreferrer">{p.source === "openstreetmap" ? h.mapSource : h.source}</a>}
      </p>
    </>
  );
}

/** The way in from the Communities pages. */
export function LocalHelpCard({ locale, t }: Props) {
  const h = t.helpNear;
  return (
    <aside className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border-l-8 border-coral-500 bg-white p-5 shadow-sm">
      <div>
        <h2 className="text-2xl text-sea-900">{h.title}</h2>
        <p className="text-slate-700">{h.cardBody}</p>
      </div>
      <Link href={href(locale, "local-help")} className={callButton}>{h.open}</Link>
    </aside>
  );
}
