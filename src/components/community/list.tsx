"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import { localName } from "@/components/marketplace/shared";
import { matchCommunities, type CommunitySummary } from "@/lib/community";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

export function CommunityList({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const c = t.community;
  const [list, setList] = useState<CommunitySummary[] | null>(null);
  const [places, setPlaces] = useState<Record<string, string[]>>({});
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!supabase) return;
    void (async () => {
      const [communities, locs] = await Promise.all([
        supabase.rpc("community_list"),
        supabase.from("locations").select("name_en, name_cy, aliases, community:communities(slug)").not("community_id", "is", null),
      ]);
      setList((communities.data ?? []) as CommunitySummary[]);
      const map: Record<string, string[]> = {};
      for (const l of (locs.data ?? []) as unknown as { name_en: string; name_cy: string; aliases: string[]; community: { slug: string } | null }[]) {
        if (!l.community) continue;
        (map[l.community.slug] ??= []).push(l.name_en, l.name_cy, ...l.aliases);
      }
      setPlaces(map);
    })();
  }, [supabase]);

  const shown = useMemo(() => matchCommunities(list ?? [], query, places), [list, query, places]);

  if (!supabase) return <Notice tone="info">{c.unavailable}</Notice>;
  if (list === null) return <p className="text-slate-600">{t.admin.common.loading}</p>;
  return (
    <div className="space-y-4">
      <label className="block max-w-md text-sm font-medium" htmlFor="community-search">
        {c.search}
        <input id="community-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={c.searchHint}
          className={inputClass} autoComplete="off" />
      </label>
      <p className="text-sm text-slate-600" aria-live="polite">{shown.length ? format(shown.length === 1 ? c.countOne : c.count, { count: shown.length }) : c.none}</p>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((m) => (
          <li key={m.slug}>
            <Link href={`${href(locale, "community")}?slug=${m.slug}`}
              className="block h-full rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 hover:ring-teal-600 focus-visible:ring-2 focus-visible:ring-teal-600">
              <span className="block text-lg font-semibold text-sea-900">{localName(m, locale)}</span>
              {m.wards.length > 0 && (
                <span className="mt-1 block text-sm text-slate-600">{format(c.wards, { wards: m.wards.map((w) => localName(w, locale)).join(", ") })}</span>
              )}
            </Link>
          </li>
        ))}
      </ul>
      <p className="text-xs text-slate-500">{c.boundaries}</p>
    </div>
  );
}
