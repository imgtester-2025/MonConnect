"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Notice } from "@/components/auth/field";
import { DefibAdvice, HelpPlaceEntry, LocalHelpCard } from "@/components/community/local-help";
import { HistoryTeaser } from "@/components/community/local-history";
import { PhotoFigure } from "@/components/content-photo";
import { DemoBadge, formatDay, localName, type Named } from "@/components/marketplace/shared";
import {
  COUNTY_COUNCIL_URL, formatKm, isStale, NORTH_WALES_POLICE_URL, osmMapLink, TRAVELINE_URL,
} from "@/lib/community";
import { communityPhoto } from "@/lib/content-photos";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { directionsUrl, type HelpDetails } from "@/lib/local-help";
import { href } from "@/lib/routes";
import { usePageMeta } from "@/components/use-page-meta";
import { getSupabase } from "@/lib/supabase/client";

type NearbyKind = "gp_surgery" | "pharmacy" | "dentist" | "hospital" | "library" | "post_office" | "other" | "defibrillator" | "food_bank" | "advice";

interface Sourced {
  source: string;
  source_url: string | null;
  licence: string | null;
  checked_at: string;
}
interface Nearby extends Sourced {
  kind: NearbyKind;
  name: string;
  name_cy: string | null;
  address: string | null;
  postcode: string | null;
  telephone: string | null;
  website: string | null;
  details: HelpDetails & { branch?: boolean; main_practice?: string };
  lat: number;
  lon: number;
  inside: boolean;
  distance_m: number;
}
interface PoliceTeam extends Sourced {
  name: string;
  name_cy: string | null;
  telephone: string | null;
  email: string | null;
  details: { officers?: { name: string | null; rank: string | null }[] };
}
interface BusRoute extends Sourced {
  name: string;
  details: { ref?: string; operator?: string; from?: string; to?: string };
}
interface Councillor {
  name: string;
  party: string | null;
  email: string | null;
  telephone: string | null;
  profile_url: string | null;
  checked_at: string;
}
interface Ward extends Named {
  slug: string;
  seats: number;
  part_en: string | null;
  part_cy: string | null;
  councillors: Councillor[];
}
interface PageData {
  community: Named & {
    slug: string;
    council_name_en: string;
    council_name_cy: string;
    council_website: string | null;
    council_email: string | null;
    council_telephone: string | null;
    council_checked_at: string | null;
  };
  places: (Named & { slug: string })[];
  wards: Ward[];
  nearby: Nearby[];
  police: PoliceTeam[];
  buses: BusRoute[];
  businesses: { count: number; sample: { slug: string; name: string; origin: "genuine" | "demo"; category: Named | null }[] };
  stale_days: number;
}

const card = "rounded-xl bg-white p-5 shadow-sm";
const link = "text-teal-700 underline";
const tel = (n: string) => `tel:${n.replace(/[^0-9+]/g, "")}`;

export function CommunityPage({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const slug = useSearchParams().get("slug") ?? "";
  const [data, setData] = useState<PageData | null | undefined>(undefined);
  const [nearbyKm, setNearbyKm] = useState(15);
  const c = t.community;

  useEffect(() => {
    if (!supabase || !slug) return;
    let active = true;
    void (async () => {
      const [page, setting] = await Promise.all([
        supabase.rpc("community_page", { p_slug: slug }),
        supabase.from("site_settings").select("value").eq("key", "communities.nearby_km").maybeSingle(),
      ]);
      if (!active) return;
      setData((page.data ?? null) as PageData | null);
      const km = Number((setting.data as { value: unknown } | null)?.value);
      if (Number.isFinite(km) && km > 0) setNearbyKm(km);
    })();
    return () => {
      active = false;
    };
  }, [supabase, slug]);

  usePageMeta({ locale, path: "community", param: "slug", value: slug, title: data && localName(data.community, locale) });

  if (!supabase) return <Notice tone="info">{c.unavailable}</Notice>;
  if (!slug || data === null) {
    return (
      <div className={card}>
        <p>{c.notFound}</p>
        <Link href={href(locale, "communities")} className={`mt-3 inline-block font-semibold ${link}`}>{c.back}</Link>
      </div>
    );
  }
  if (data === undefined) return <p className="text-slate-600">{t.admin.common.loading}</p>;

  const m = data.community;
  const photo = communityPhoto(m.slug);
  const byKind = (k: NearbyKind) => data.nearby.filter((n) => n.kind === k);
  const sourceNote = (s: Sourced) => (
    <p className="mt-1 text-xs text-slate-500">
      {format(c.source, { licence: s.licence ?? s.source, date: formatDay(s.checked_at, locale) })}
      {isStale(s.checked_at, data.stale_days) && <> <strong className="text-amber-800">{c.stale}</strong></>}
    </p>
  );
  const nearbyList = (k: keyof typeof c.kinds) => {
    const rows = byKind(k);
    return (
      <div key={k}>
        <h3 className="font-semibold text-sea-900">{c.kinds[k]}</h3>
        {rows.length === 0 ? <p className="text-sm text-slate-600">{format(c.noneNearby, { km: nearbyKm })}</p> : (
          <ul className="mt-1 divide-y divide-slate-100">
            {rows.map((n) => (
              <li key={`${n.kind}-${n.name}-${n.lat}`} className="py-2 text-sm" data-kind={n.kind}>
                <p className="font-semibold">{locale === "cy" && n.name_cy ? n.name_cy : n.name}</p>
                {n.details.branch && n.details.main_practice && <p className="text-slate-600">{format(c.branchOf, { main: n.details.main_practice })}</p>}
                {(n.address || n.postcode) && <p className="text-slate-600">{[n.address, n.postcode].filter(Boolean).join(", ")}</p>}
                <p className="text-slate-600">
                  {n.inside ? c.inside : format(c.away, { km: formatKm(n.distance_m, locale) })}
                  {" · "}<a className={link} href={osmMapLink(n.lat, n.lon)} target="_blank" rel="noopener noreferrer">{c.map}</a>
                  {" · "}<a className={link} href={directionsUrl(n)} target="_blank" rel="noopener noreferrer" aria-label={format(t.helpNear.directionsTo, { name: n.name })}>{t.helpNear.directions}</a>
                  {n.telephone && <> · <a className={link} href={tel(n.telephone)}>{n.telephone}</a></>}
                  {n.website && <> · <a className={link} href={n.website} target="_blank" rel="noopener noreferrer nofollow">{n.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}</a></>}
                </p>
                {n.details.opening_hours && <p className="text-xs text-slate-500">{n.details.opening_hours}</p>}
                {sourceNote(n)}
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  };

  return (
    <article className="space-y-6">
      <Link href={href(locale, "communities")} className={`text-sm font-semibold ${link}`}>← {c.back}</Link>
      {photo && <PhotoFigure photo={photo} alt={localName(m, locale)} t={t} />}
      <header className={card}>
        <h1 className="text-3xl font-bold text-sea-900">{localName(m, locale)}</h1>
        {data.places.length > 0 && (
          <p className="mt-1 text-slate-600">{format(c.includes, { places: data.places.map((p) => localName(p, locale)).join(", ") })}</p>
        )}
        <div className="mt-3 rounded-lg bg-sand-100 p-3 text-sm">
          <p className="font-semibold text-sea-900">{locale === "cy" ? m.council_name_cy : m.council_name_en}</p>
          {m.council_website || m.council_email || m.council_telephone ? (
            <p className="mt-1 flex flex-wrap gap-x-3">
              {m.council_website && <a className={link} href={m.council_website} target="_blank" rel="noopener noreferrer">{c.councilWebsite}</a>}
              {m.council_email && <a className={link} href={`mailto:${m.council_email}`}>{m.council_email}</a>}
              {m.council_telephone && <a className={link} href={tel(m.council_telephone)}>{m.council_telephone}</a>}
              {m.council_checked_at && <span className="text-xs text-slate-500">{format(c.checked, { date: formatDay(m.council_checked_at, locale) })}</span>}
            </p>
          ) : <p className="mt-1 text-slate-600">{c.councilMissing}</p>}
        </div>
      </header>

      <HistoryTeaser slug={m.slug} name={localName(m, locale)} locale={locale} t={t} />
      <LocalHelpCard locale={locale} t={t} />
      <div className="grid items-start gap-6 lg:grid-cols-3">
        {(["defibrillator", "food_bank", "advice"] as const).map((k) => (
          <section key={k} className={card} aria-labelledby={k} data-help-kind={k}>
            <h2 id={k} className="text-xl font-bold text-sea-900">{t.helpNear.kinds[k]}</h2>
            {k === "defibrillator" && <DefibAdvice locale={locale} t={t} listed={byKind(k).length > 0} />}
            {byKind(k).length === 0 && <p className="mt-2 text-sm text-slate-600">{k === "defibrillator" ? format(c.noneNearby, { km: nearbyKm }) : t.helpNear.none}</p>}
            <ul className="mt-2 divide-y divide-slate-100">
              {byKind(k).map((n) => (
                <li key={`${n.name}-${n.lat}-${n.lon}`} className="py-3"><HelpPlaceEntry place={n} metres={n.distance_m} locale={locale} t={t} /></li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className={card} aria-labelledby="health">
          <h2 id="health" className="text-xl font-bold text-sea-900">{c.health}</h2>
          <div className="mt-2 space-y-4">{(["gp_surgery", "pharmacy", "dentist", "hospital"] as const).map(nearbyList)}</div>
        </section>

        <div className="space-y-6">
          <section className={card} aria-labelledby="police">
            <h2 id="police" className="text-xl font-bold text-sea-900">{c.police}</h2>
            <p className="mt-1 text-sm text-slate-700">{c.policeIntro}</p>
            {data.police.length === 0 ? <p className="mt-2 text-sm text-slate-600">{c.noPolice}</p> : (
              <ul className="mt-2 space-y-3">
                {data.police.map((p) => (
                  <li key={p.name} className="text-sm" data-kind="police_team">
                    <p className="font-semibold">{format(c.policeTeam, { name: p.name })}</p>
                    {p.details.officers && p.details.officers.length > 0 && (
                      <details className="text-slate-600">
                        <summary className="cursor-pointer">{format(c.officers, { count: p.details.officers.length })}</summary>
                        <ul className="mt-1 list-disc pl-5">
                          {p.details.officers.map((o, i) => <li key={i}>{[o.rank, o.name].filter(Boolean).join(" ")}</li>)}
                        </ul>
                      </details>
                    )}
                    <p className="flex flex-wrap gap-x-3">
                      {p.source_url && <a className={link} href={p.source_url} target="_blank" rel="noopener noreferrer">{c.policeLink}</a>}
                      {p.telephone && <a className={link} href={tel(p.telephone)}>{p.telephone}</a>}
                      {p.email && <a className={link} href={`mailto:${p.email}`}>{p.email}</a>}
                    </p>
                    {sourceNote(p)}
                  </li>
                ))}
              </ul>
            )}
            <a className={`mt-2 inline-block text-sm ${link}`} href={NORTH_WALES_POLICE_URL} target="_blank" rel="noopener noreferrer">{c.policeReport}</a>
          </section>

          <section className={card} aria-labelledby="wards">
            <h2 id="wards" className="text-xl font-bold text-sea-900">{c.wardTitle}</h2>
            <ul className="mt-2 space-y-3">
              {data.wards.map((w) => (
                <li key={w.slug} className="text-sm">
                  <p className="font-semibold">{localName(w, locale)}</p>
                  {(locale === "cy" ? w.part_cy : w.part_en) && <p className="text-slate-600">{format(c.wardPart, { part: (locale === "cy" ? w.part_cy : w.part_en)! })}</p>}
                  <p className="text-slate-600">{format(c.seats, { count: w.seats })}</p>
                  {w.councillors.length === 0 ? (
                    <p className="mt-1 text-slate-600">{c.noCouncillors} <a className={link} href={COUNTY_COUNCIL_URL} target="_blank" rel="noopener noreferrer">{c.countyCouncil}</a></p>
                  ) : (
                    <ul className="mt-1 space-y-1">
                      {w.councillors.map((k) => (
                        <li key={k.name}>
                          <span className="font-medium">{k.name}</span>{k.party && <span className="text-slate-600"> ({k.party})</span>}
                          <span className="flex flex-wrap gap-x-3">
                            {k.email && <a className={link} href={`mailto:${k.email}`}>{k.email}</a>}
                            {k.telephone && <a className={link} href={tel(k.telephone)}>{k.telephone}</a>}
                            {k.profile_url && <a className={link} href={k.profile_url} target="_blank" rel="noopener noreferrer">{c.countyCouncil}</a>}
                          </span>
                          <span className="text-xs text-slate-500">{format(c.checked, { date: formatDay(k.checked_at, locale) })}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </div>

        <section className={card} aria-labelledby="buses">
          <h2 id="buses" className="text-xl font-bold text-sea-900">{c.buses}</h2>
          <p className="mt-1 text-sm text-slate-700">{c.busesIntro}</p>
          {data.buses.length === 0 ? <p className="mt-2 text-sm text-slate-600">{c.noBuses}</p> : (
            <ul className="mt-2 divide-y divide-slate-100">
              {data.buses.map((b) => (
                <li key={`${b.details.ref}-${b.name}`} className="py-2 text-sm" data-kind="bus_route">
                  <p className="font-semibold">{b.details.ref ? format(c.busRoute, { ref: b.details.ref }) : b.name}</p>
                  {b.details.ref && <p className="text-slate-600">{b.name}</p>}
                  {b.details.operator && <p className="text-xs text-slate-500">{format(c.operator, { operator: b.details.operator })}</p>}
                  {sourceNote(b)}
                </li>
              ))}
            </ul>
          )}
          <a className={`mt-2 inline-block text-sm ${link}`} href={TRAVELINE_URL} target="_blank" rel="noopener noreferrer">{c.traveline}</a>
        </section>

        <section className={card} aria-labelledby="services">
          <h2 id="services" className="text-xl font-bold text-sea-900">{c.servicesTitle}</h2>
          <div className="mt-2 space-y-4">{(["library", "post_office"] as const).map(nearbyList)}</div>
          {byKind("other").length > 0 && <div className="mt-4">{nearbyList("other")}</div>}
        </section>
      </div>

      <section className={card} aria-labelledby="businesses">
        <h2 id="businesses" className="text-xl font-bold text-sea-900">{c.businesses}</h2>
        {data.businesses.count === 0 ? <p className="mt-1 text-sm text-slate-600">{c.noBusinesses}</p> : (
          <>
            <p className="mt-1 text-sm text-slate-600">{format(c.businessCount, { count: data.businesses.count })}</p>
            <ul className="mt-2 grid gap-2 sm:grid-cols-2">
              {data.businesses.sample.map((b) => (
                <li key={b.slug} className="text-sm">
                  <Link className={`font-semibold ${link}`} href={`${href(locale, "business")}?slug=${b.slug}`}>{b.name}</Link>
                  {b.origin === "demo" && <> <DemoBadge t={t} /></>}
                  {b.category && <span className="text-slate-600"> · {localName(b.category, locale)}</span>}
                </li>
              ))}
            </ul>
          </>
        )}
        <Link className={`mt-3 inline-block text-sm ${link}`} href={href(locale, "businesses")}>{c.allBusinesses}</Link>
      </section>

      <p className="text-xs text-slate-500">{c.boundaries}</p>
    </article>
  );
}
