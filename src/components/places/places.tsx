"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import { CardPhoto, PhotoCreditLine, PhotoFigure } from "@/components/content-photo";
import { DemoBadge, formatDay, localName } from "@/components/marketplace/shared";
import { communityPhoto, placePhoto, type ContentPhoto } from "@/lib/content-photos";
import { illustration, placeTheme } from "@/lib/illustrations";
import type { CommunityBrief } from "@/lib/events";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import {
  cuisineLabel, directionsLink, distanceLabel, eatFilters, eatTypes, hygieneTone, placeName, placePages, sportFilters, sportTypes, visitFilters, visitTypes,
  type HygieneRating, type PlaceCard, type PlaceDetail, type PlaceFilter, type PlaceKind, type PlaceType,
} from "@/lib/places";
import { href } from "@/lib/routes";
import { ViewToggle, type ListOrMap } from "@/components/live-map/view-toggle";
import { BookTable } from "@/components/places/book-table";
import { PlaceMap } from "@/components/places/place-map";
import { SaveButton } from "@/components/places/save-button";
import { RatingLine, Reviews } from "@/components/reviews/reviews";
import { countedLink } from "@/components/visits/link-click";
import { usePageMeta } from "@/components/use-page-meta";
import { byLabel, byName } from "@/lib/sort";
import { getSupabase } from "@/lib/supabase/client";

const pageSize = 60;
/** The most the database returns at once; the map asks again until it has everything. */
const mapPage = 200;

function HygieneBadge({ rating, t }: { rating: HygieneRating | null; t: Dictionary }) {
  if (!rating) return null;
  const label = /^[0-5]$/.test(rating) ? format(t.places.hygiene.short, { rating }) : t.places.hygiene.values[rating];
  return <span className={`rounded px-1.5 py-0.5 ${hygieneTone(rating)}`} title={t.places.hygiene.label}>{label}</span>;
}

/** The place itself if we have it; otherwise its community, or the kind of food it serves, labelled as such. */
function cardPhoto(p: PlaceCard, t: Dictionary, locale: Locale): { photo: ContentPhoto; label?: string } {
  const own = placePhoto(p);
  if (own) return { photo: own };
  const theme = placeTheme(p);
  const area = theme ? null : communityPhoto(p.community?.slug);
  if (area && p.community) return { photo: area, label: format(t.photos.areaPhoto, { place: localName(p.community, locale) }) };
  return { photo: illustration(theme ?? "general", p.id), label: t.photos.illustrative };
}

export function PlaceListCard({ p, t, locale }: { p: PlaceCard; t: Dictionary; locale: Locale }) {
  const award = locale === "cy" ? p.award_cy || p.award_en : p.award_en;
  const { photo, label } = cardPhoto(p, t, locale);
  return (
    <li className="group relative flex flex-col overflow-hidden rounded-2xl bg-white shadow-sm transition focus-within:ring-2 focus-within:ring-teal-600 hover:shadow-xl">
      <Link href={`${href(locale, "place")}?id=${p.id}`} data-place={p.type}
        className="block grow rounded-xl focus-visible:outline-none">
        <CardPhoto photo={photo} label={label} />
        <span className="flex flex-wrap gap-1.5 px-4 pt-3 text-xs font-semibold">
          <span className="rounded bg-sea-100 px-1.5 py-0.5 text-sea-900">{t.places.type[p.type]}</span>
          <HygieneBadge rating={p.hygiene_rating} t={t} />
          {p.free && <span className="rounded bg-teal-100 px-1.5 py-0.5 text-teal-800">{t.places.free}</span>}
          {award && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900">{award}</span>}
          {p.origin === "demo" && <DemoBadge t={t} />}
        </span>
        <span className="mt-1 block px-4 text-lg font-semibold text-sea-900">{placeName(p, locale)}</span>
        <span className="block px-4 pb-3 text-sm text-slate-600">
          {[p.community && localName(p.community, locale), p.cuisine.slice(0, 3).map(cuisineLabel).join(", ")].filter(Boolean).join(" · ")}
        </span>
      </Link>
      {p.kind === "eat_drink" && <BookTable id={p.id} name={placeName(p, locale)} t={t} className="px-4 pb-3" />}
      <SaveButton id={p.id} name={placeName(p, locale)} t={t} className="absolute right-3 top-3" />
      <PhotoCreditLine photo={photo} t={t} className="block truncate px-4 pb-2 text-[11px] text-slate-500" />
    </li>
  );
}

/** Best-rated places, only once enough genuine reviews exist; nothing is shown before that. */
function BestRated({ kind, type, locale, t }: { kind: PlaceKind; type: PlaceType | ""; locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const [rows, setRows] = useState<(PlaceCard & { review_count: number; review_average: number })[]>([]);
  const [min, setMin] = useState(5);
  useEffect(() => {
    if (!supabase) return;
    void supabase.rpc("top_rated_places", { p_kind: kind, p_type: type || null, p_limit: 6 }).then(({ data }) => setRows((data ?? []) as typeof rows));
    void supabase.from("site_settings").select("value").eq("key", "reviews.min_sample").maybeSingle().then(({ data }) => data && setMin(Number(data.value) || 5));
  }, [supabase, kind, type]);
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="best-rated" className="rounded-xl bg-white p-4 shadow-sm" data-best-rated>
      <h2 id="best-rated" className="text-lg font-bold text-sea-900">{t.reviews.bestRated}</h2>
      <ol className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((p) => (
          <li key={p.id}>
            <Link href={`${href(locale, "place")}?id=${p.id}`} className="block rounded-lg p-2 ring-1 ring-slate-200 hover:ring-teal-600">
              <span className="block font-semibold text-sea-900">{placeName(p, locale)}</span>
              <RatingLine summary={{ count: p.review_count, average: p.review_average, distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }, criteria: {}, criteria_set: null }} t={t} locale={locale} />
            </Link>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-xs text-slate-500">{format(t.reviews.bestRatedNote, { min })}</p>
    </section>
  );
}

/** `family` is the filter that has its own button beside the types: places for children, or clubs that take them. */
const sections = {
  eat_drink: { types: eatTypes, filters: eatFilters, hint: "searchHintEat", back: "backEat", sources: ["fsa", "openstreetmap"], family: null },
  visit: { types: visitTypes, filters: visitFilters, hint: "searchHintVisit", back: "backVisit", sources: ["datamap_wales", "mon_connect", "openstreetmap"], family: "children" },
  sport: { types: sportTypes, filters: sportFilters, hint: "searchHintSport", back: "backSport", sources: ["mon_connect", "openstreetmap"], family: "juniors" },
} as const;

/** One section (Eat & Drink, Places to Visit or Sport & Leisure): filters, search and cards. */
export function PlacesList({ kind, locale, t }: { kind: PlaceKind; locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const pl = t.places;
  const section = sections[kind];
  const types: readonly PlaceType[] = section.types;
  const filters: readonly PlaceFilter[] = section.filters;
  // A link can open the list already filtered: ?type=beach or ?q=Llanddwyn.
  const params = useSearchParams();
  const wanted = params.get("type");
  const [type, setType] = useState<PlaceType | "">(types.find((k) => k === wanted) ?? "");
  const [community, setCommunity] = useState(() => (params.get("community") ?? "").replace(/[^a-z0-9-]/g, "").slice(0, 60));
  const [filter, setFilter] = useState<PlaceFilter | "">(filters.find((k) => k === params.get("filter")) ?? "");
  const [view, setView] = useState<ListOrMap>(params.get("view") === "map" ? "map" : "list");
  const [pins, setPins] = useState<PlaceCard[] | null>(null);
  const [hygiene, setHygiene] = useState("");
  const [query, setQuery] = useState(() => (params.get("q") ?? "").slice(0, 100));
  const [debounced, setDebounced] = useState(query);
  const [communities, setCommunities] = useState<CommunityBrief[]>([]);
  const [rows, setRows] = useState<PlaceCard[] | null>(null);
  const [total, setTotal] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const h = setTimeout(() => setDebounced(query), 250);
    return () => clearTimeout(h);
  }, [query]);
  useEffect(() => {
    if (!supabase) return;
    void supabase.rpc("community_list").then(({ data }) => setCommunities((data ?? []) as CommunityBrief[]));
  }, [supabase]);

  const search = {
    p_kind: kind, p_type: type || null, p_community: community || null, p_query: debounced || null,
    p_filter: filter || null, p_min_hygiene: hygiene ? Number(hygiene) : null,
  };
  async function load(offset: number) {
    if (!supabase) return;
    const { data, error } = await supabase.rpc("places_list", { ...search, p_limit: pageSize, p_offset: offset });
    setFailed(!!error);
    const r = (data ?? { total: 0, rows: [] }) as { total: number; rows: PlaceCard[] };
    setTotal(r.total);
    setRows((prev) => (offset ? [...(prev ?? []), ...r.rows] : r.rows));
  }
  useEffect(() => {
    setRows(null);
    void load(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, type, community, filter, hygiene, debounced]);

  // The map shows every match, not just the first page of the list.
  useEffect(() => {
    if (!supabase || view !== "map") return;
    let cancelled = false;
    void (async () => {
      const all: PlaceCard[] = [];
      for (;;) {
        const { data, error } = await supabase.rpc("places_list", { ...search, p_limit: mapPage, p_offset: all.length });
        if (cancelled) return;
        if (error) return setFailed(true);
        const r = (data ?? { total: 0, rows: [] }) as { total: number; rows: PlaceCard[] };
        all.push(...r.rows);
        if (r.rows.length === 0 || all.length >= r.total) break;
      }
      setPins(all);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, view, type, community, filter, hygiene, debounced]);

  if (!supabase) return <Notice tone="info">{pl.unavailable}</Notice>;
  const sorted = byName(communities, locale);
  const family = section.family;
  const familyOnly = !!family && filter === family;
  // Choosing a type leaves the children's list, and the children's list covers every type.
  const pickType = (k: PlaceType | "") => { setType(k); if (familyOnly) setFilter(""); };
  const chips = [
    { key: "all", label: pl.allTypes, on: !type && !familyOnly, pick: () => pickType("") },
    ...(family ? [{ key: family, label: pl.filters[family], on: familyOnly, pick: () => { setType(""); setFilter(family); } }] : []),
    ...types.map((k) => ({ key: k as string, label: pl.types[k], on: type === k && !familyOnly, pick: () => pickType(k) })),
  ];
  // On a phone these would push the map off the screen, so there they go beneath it.
  const refine = (
    <div className={`grid gap-3 rounded-xl bg-white p-4 shadow-sm ${kind === "eat_drink" ? "sm:grid-cols-4" : "sm:grid-cols-3"}`}>
      <label className="block text-sm font-medium" htmlFor="pl-q">
        {pl.search}
        <input id="pl-q" type="search" className={inputClass} value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder={pl[section.hint]} autoComplete="off" />
      </label>
      <label className="block text-sm font-medium" htmlFor="pl-community">
        {pl.community}
        <select id="pl-community" className={inputClass} value={community} onChange={(e) => setCommunity(e.target.value)}>
          <option value="">{pl.allCommunities}</option>
          {sorted.map((c) => <option key={c.slug} value={c.slug}>{localName(c, locale)}</option>)}
        </select>
      </label>
      <label className="block text-sm font-medium" htmlFor="pl-filter">
        {pl.filter}
        <select id="pl-filter" className={inputClass} value={familyOnly ? "" : filter} onChange={(e) => setFilter(e.target.value as PlaceFilter | "")}>
          <option value="">{pl.anything}</option>
          {byLabel(filters.filter((f) => f !== family), (f) => pl.filters[f], locale).map((f) => <option key={f} value={f}>{pl.filters[f]}</option>)}
        </select>
      </label>
      {kind === "eat_drink" && (
        <label className="block text-sm font-medium" htmlFor="pl-hygiene">
          {pl.minHygiene}
          <select id="pl-hygiene" className={inputClass} value={hygiene} onChange={(e) => setHygiene(e.target.value)}>
            <option value="">{pl.anyRating}</option>
            {["5", "4", "3"].map((r) => <option key={r} value={r}>{format(pl.ratingAtLeast, { rating: r })}</option>)}
          </select>
        </label>
      )}
    </div>
  );
  return (
    <div className="space-y-5">
      <ViewToggle view={view} onChange={setView} t={t} />
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 py-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0" role="group" aria-label={pl.allTypes}>
        {chips.map((c) => (
          <button key={c.key} type="button" aria-pressed={c.on} onClick={c.pick}
            className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-semibold ring-1 ${c.on ? "bg-sea-900 text-white ring-sea-900" : "bg-white text-sea-900 ring-slate-300 hover:ring-teal-600"}`}>
            {c.label}
          </button>
        ))}
      </div>
      {view === "list" && !debounced && !community && !filter && !hygiene && <BestRated kind={kind} type={type} locale={locale} t={t} />}
      {view === "list" && refine}
      {failed && <Notice tone="error">{t.auth.genericError}</Notice>}
      {rows !== null && rows.length > 0 && (
        <p className="text-slate-700" aria-live="polite">{total === 1 ? pl.countOne : format(pl.count, { count: total })}</p>
      )}
      {view === "map" ? <><PlaceMap places={pins} locale={locale} t={t} />{refine}</> : rows === null ? <p className="text-slate-600">{pl.loading}</p> : rows.length === 0 ? (
        <p className="rounded-xl bg-white p-4 text-slate-700 shadow-sm">{pl.none}</p>
      ) : (
        <>
          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {rows.map((p) => <PlaceListCard key={p.id} p={p} t={t} locale={locale} />)}
          </ul>
          {rows.length < total && (
            <button type="button" onClick={() => load(rows.length)} className="rounded-md border border-slate-300 bg-white px-4 py-2 font-semibold text-sea-900 hover:bg-slate-50">
              {pl.more}
            </button>
          )}
        </>
      )}
      <p className="text-xs text-slate-500">
        {section.sources.map((s) => pl.place.sourceNames[s]).join(" · ")}
      </p>
    </div>
  );
}

const row = "grid gap-1 border-t border-slate-100 py-3 sm:grid-cols-[11rem_1fr]";

export function PlacePage({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const id = useSearchParams().get("id");
  const pl = t.places;
  const pp = pl.place;
  const [p, setP] = useState<PlaceDetail | null | undefined>(undefined);

  useEffect(() => {
    if (!supabase || !id) return setP(null);
    setP(undefined);
    void supabase.rpc("place_page", { p_id: id }).then(({ data }) => setP((data as PlaceDetail | null) ?? null));
  }, [supabase, id]);

  usePageMeta({ locale, path: "place", param: "id", value: id, title: p && placeName(p, locale), description: p && (locale === "cy" ? p.summary_cy || p.summary_en : p.summary_en || p.summary_cy) });

  if (!supabase) return <Notice tone="info">{pl.unavailable}</Notice>;
  if (p === undefined) return <p className="text-slate-600">{pl.loading}</p>;
  const backTo = (k: PlaceKind) => (
    <Link href={href(locale, placePages[k])} className="text-sm font-semibold text-teal-700 underline">
      ← {pp[sections[k].back]}
    </Link>
  );
  if (p === null) return <div className="space-y-4">{backTo("visit")}<Notice tone="info">{pp.notFound}</Notice></div>;

  const d = p.details as Record<string, string | boolean | null | undefined>;
  const summary = locale === "cy" ? p.summary_cy || p.summary_en : p.summary_en || p.summary_cy;
  const described = locale === "cy" && d.description_cy ? d.description_cy : d.description;
  const description = summary || (typeof described === "string" ? described : null);
  const award = locale === "cy" ? p.award_cy || p.award_en : p.award_en;
  const facilities = Object.entries(p.facilities).filter(([, v]) => v).map(([k]) => k as keyof typeof pl.facilityYes).filter((k) => k in pl.facilityYes);
  const otherName = locale === "cy" ? (p.name_cy ? p.name : null) : p.name_cy;

  const photo = placePhoto(p);
  // With no photo of the place itself, show its community and say that's what it is.
  const area = photo || p.origin === "demo" ? null : communityPhoto(p.community?.slug);

  return (
    <article className="space-y-4">
      {backTo(p.kind)}
      {photo && <PhotoFigure photo={photo} alt={placeName(p, locale)} t={t} />}
      {area && p.community && (
        <PhotoFigure photo={area} alt={localName(p.community, locale)} t={t}
          caption={format(t.photos.areaPhoto, { place: localName(p.community, locale) })} />
      )}
      <div className="rounded-xl bg-white p-6 shadow-sm">
        <div className="flex flex-wrap gap-1.5 text-xs font-semibold">
          <span className="rounded bg-sea-100 px-1.5 py-0.5 text-sea-900">{pl.type[p.type]}</span>
          {award && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900">{award}</span>}
          {p.origin === "demo" && <DemoBadge t={t} />}
        </div>
        <div className="mt-2 flex items-start justify-between gap-4">
          <h1 className="text-4xl text-sea-900 sm:text-5xl">{placeName(p, locale)}</h1>
          <SaveButton id={p.id} name={placeName(p, locale)} t={t} className="shrink-0 ring-1 ring-slate-200" />
        </div>
        {otherName && otherName !== placeName(p, locale) && <p className="text-lg text-slate-600" lang={locale === "cy" ? "en" : "cy"}>{otherName}</p>}
        {description && <p className="mt-3 text-slate-800">{description}</p>}
        {p.kind === "eat_drink" && <BookTable id={p.id} name={placeName(p, locale)} t={t} detail className="mt-4" />}

        {p.hygiene_rating && (
          <div className={`mt-4 rounded-lg p-3 ${hygieneTone(p.hygiene_rating)}`} data-hygiene={p.hygiene_rating}>
            <p className="font-semibold">{pl.hygiene.label}: {pl.hygiene.values[p.hygiene_rating]}</p>
            {p.hygiene_rating_date && <p className="text-sm">{format(pl.hygiene.inspected, { date: formatDay(p.hygiene_rating_date, locale) })}</p>}
            {typeof d.fsa_url === "string" && <a href={d.fsa_url} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold underline">{pl.hygiene.link}</a>}
          </div>
        )}

        <dl className="mt-4">
          {(p.address || p.community) && (
            <div className={row}>
              <dt className="font-semibold">{pp.address}</dt>
              <dd>
                {[p.address, p.postcode].filter(Boolean).join(", ")}
                {p.community && (
                  <> {p.address ? "· " : ""}<Link href={`${href(locale, "community")}?slug=${p.community.slug}`} className="text-teal-700 underline">{localName(p.community, locale)}</Link></>
                )}
                <a href={directionsLink(p.lat, p.lon)} target="_blank" rel="noopener noreferrer" className="mt-1 block font-semibold text-teal-700 underline">{pp.map}</a>
              </dd>
            </div>
          )}
          {p.telephone && <div className={row}><dt className="font-semibold">{pp.phone}</dt><dd><a className="text-teal-700 underline" href={`tel:${p.telephone.replace(/\s+/g, "")}`}>{p.telephone}</a></dd></div>}
          {p.website && <div className={row}><dt className="font-semibold">{pp.website}</dt><dd><a className="break-all text-teal-700 underline" href={p.website} {...countedLink("website", "place", p.id)} target="_blank" rel="noopener noreferrer nofollow">{new URL(p.website).hostname.replace(/^www\./, "")}</a></dd></div>}
          {p.opening_hours && (
            <div className={row}>
              <dt className="font-semibold">{pp.hours}</dt>
              <dd><span className="font-mono text-sm">{p.opening_hours}</span><span className="block text-xs text-slate-500">{pp.hoursNote}</span></dd>
            </div>
          )}
          {p.cuisine.length > 0 && <div className={row}><dt className="font-semibold">{pp.cuisine}</dt><dd>{p.cuisine.map(cuisineLabel).join(", ")}</dd></div>}
          {facilities.length > 0 && <div className={row}><dt className="font-semibold">{pp.facilities}</dt><dd>{facilities.map((f) => pl.facilityYes[f]).join(" · ")}</dd></div>}
          {typeof d.site_type === "string" && <div className={row}><dt className="font-semibold">{pp.siteType}</dt><dd>{d.site_type}{typeof d.managed_by === "string" && <span className="block text-sm text-slate-600">{format(pp.managedBy, { org: d.managed_by })}</span>}</dd></div>}
          {p.designation && <div className={row}><dt className="font-semibold">{pp.designation}</dt><dd>{p.designation}</dd></div>}
          {p.free && <div className={row}><dt className="font-semibold">{pp.entry}</dt><dd>{pp.freeEntry}</dd></div>}
        </dl>
        {p.business ? (
          <Link href={`${href(locale, "business")}?slug=${p.business.slug}`} className="mt-4 inline-block font-semibold text-teal-700 underline">{format(pp.business, { name: p.business.name })}</Link>
        ) : p.kind !== "visit" ? (
          <p className="mt-4 rounded-md bg-sand-100 p-3 text-sm">{p.kind === "sport" ? pp.claimSport : pp.claim} <Link href={href(locale, "advertise")} className="font-semibold text-teal-700 underline">{pp.claimLink}</Link></p>
        ) : null}
      </div>

      {p.nearby.length > 0 && (
        <section className="rounded-xl bg-white p-6 shadow-sm" aria-labelledby="nearby-heading">
          <h2 id="nearby-heading" className="text-xl font-bold text-sea-900">{pp.nearby}</h2>
          <ul className="mt-2 space-y-1">
            {p.nearby.map((n) => (
              <li key={n.id}>
                <Link href={`${href(locale, "place")}?id=${n.id}`} className="font-medium text-teal-700 underline">{placeName(n, locale)}</Link>
                <span className="text-sm text-slate-600"> · {pl.type[n.type]} · {distanceLabel(n.distance_m, pp)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Reviews target="place" id={p.id} locale={locale} t={t} />

      <footer className="space-y-1 text-xs text-slate-500">
        <p>{pp.sources}: {p.sources.map((s) => pp.sourceNames[s]).join(" · ")}</p>
        <p>{p.verified_at ? format(pp.verified, { date: formatDay(p.verified_at, locale) }) : format(pp.checked, { date: formatDay(p.checked_at, locale) })}</p>
        <p>{pp.correction}</p>
      </footer>
    </article>
  );
}
