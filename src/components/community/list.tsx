"use client";

import Link from "next/link";
import { Fragment, useEffect, useMemo, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import { CardPhoto, PhotoCreditLine } from "@/components/content-photo";
import { VillageMap } from "@/components/community/village-map";
import { ViewToggle, type ListOrMap } from "@/components/live-map/view-toggle";
import { localName } from "@/components/marketplace/shared";
import { matchCommunities, placeIndex, placesIn, type CommunityPlace, type CommunitySummary } from "@/lib/community";
import { communityPhoto } from "@/lib/content-photos";
import { illustration } from "@/lib/illustrations";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

export function CommunityList({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const c = t.community;
  const [list, setList] = useState<CommunitySummary[] | null>(null);
  const [places, setPlaces] = useState<Record<string, CommunityPlace[]>>({});
  const [query, setQuery] = useState("");
  const [view, setView] = useState<ListOrMap>("list");

  useEffect(() => {
    if (!supabase) return;
    void (async () => {
      const [communities, locs] = await Promise.all([
        supabase.rpc("community_list"),
        supabase.from("locations").select("name_en, name_cy, aliases, community:communities(slug)").eq("active", true).not("community_id", "is", null),
      ]);
      setList((communities.data ?? []) as CommunitySummary[]);
      const map: Record<string, CommunityPlace[]> = {};
      for (const l of (locs.data ?? []) as unknown as (CommunityPlace & { community: { slug: string } | null })[]) {
        if (!l.community) continue;
        (map[l.community.slug] ??= []).push(l);
      }
      setPlaces(map);
    })();
  }, [supabase]);

  const shown = useMemo(() => matchCommunities(list ?? [], query, places), [list, query, places]);
  const index = useMemo(() => placeIndex(list ?? [], places, locale), [list, places, locale]);

  if (!supabase) return <Notice tone="info">{c.unavailable}</Notice>;
  if (view === "map") return <div className="space-y-4"><ViewToggle view={view} onChange={setView} t={t} /><VillageMap locale={locale} t={t} /></div>;
  if (list === null) return <p className="text-slate-600">{t.admin.common.loading}</p>;
  return (
    <div className="space-y-4">
      <ViewToggle view={view} onChange={setView} t={t} />
      <label className="block max-w-md text-sm font-medium" htmlFor="community-search">
        {c.search}
        <input id="community-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={c.searchHint}
          className={inputClass} autoComplete="off" />
      </label>
      {index.length > 0 && <a href="#villages-az" className="inline-block text-sm font-semibold text-teal-700 underline">{c.villagesTitle}</a>}
      <p className="text-sm text-slate-600" aria-live="polite">{shown.length ? format(shown.length === 1 ? c.countOne : c.count, { count: shown.length }) : c.none}</p>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((m) => {
          const own = communityPhoto(m.slug);
          const inside = placesIn(m, places[m.slug] ?? [], query, locale);
          const photo = own ?? illustration("general", m.slug);
          return (
          <li key={m.slug} className="flex flex-col rounded-xl bg-white shadow-sm ring-1 ring-slate-200 focus-within:ring-2 focus-within:ring-teal-600 hover:ring-teal-600">
            <Link href={`${href(locale, "community")}?slug=${m.slug}`}
              className="block grow rounded-xl focus-visible:outline-none">
              <CardPhoto photo={photo} label={own ? undefined : t.photos.illustrative} />
              <span className="block px-4 pt-3 text-lg font-semibold text-sea-900">{localName(m, locale)}</span>
              {inside.length > 0 && (
                <span className="mt-1 block px-4 text-sm text-slate-800" data-villages>
                  {inside.map((p, i) => (
                    <Fragment key={p.name}>{i > 0 && ", "}{p.found ? <mark className="rounded bg-sun-300 px-0.5 font-semibold text-sea-900">{p.name}</mark> : p.name}</Fragment>
                  ))}
                </span>
              )}
              {m.wards.length > 0 && (
                <span className="mt-1 block px-4 text-sm text-slate-600">{format(c.wards, { wards: m.wards.map((w) => localName(w, locale)).join(", ") })}</span>
              )}
              <span className="block pb-3" />
            </Link>
            <PhotoCreditLine photo={photo} t={t} className="block truncate px-4 pb-2 text-[11px] text-slate-500" />
          </li>
          );
        })}
      </ul>
      {index.length > 0 && (
        <section aria-labelledby="villages-az" className="rounded-xl bg-white p-5 shadow-sm">
          <h2 id="villages-az" className="scroll-mt-32 text-2xl font-bold text-sea-900">{c.villagesTitle}</h2>
          <p className="mt-1 text-sm text-slate-700">{c.villagesIntro}</p>
          <ul className="mt-3 gap-x-6 sm:columns-2 lg:columns-3">
            {index.map((p) => (
              <li key={`${p.slug}-${p.name}`} className="break-inside-avoid py-1 text-sm">
                <Link href={`${href(locale, "community")}?slug=${p.slug}`} className="font-semibold text-teal-700 underline">{p.name}</Link>
                {p.community && <span className="text-slate-600"> · {p.community}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="text-xs text-slate-500">{c.boundaries}</p>
    </div>
  );
}
