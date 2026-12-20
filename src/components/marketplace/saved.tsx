"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Notice } from "@/components/auth/field";
import { buttonSecondary } from "@/components/admin/ui";
import { cardColumns, ListingCard, useMemberId, type CardListing } from "@/components/marketplace/shared";
import type { Dictionary, Locale } from "@/lib/i18n";
import { kindSlug, liveStatuses, type ListingKind } from "@/lib/marketplace/model";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

interface SavedSearch {
  id: string;
  kind: ListingKind;
  name: string;
  query: Record<string, string>;
}

export function SavedItems({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const router = useRouter();
  const uid = useMemberId(supabase);
  const [favourites, setFavourites] = useState<CardListing[] | null>(null);
  const [searches, setSearches] = useState<SavedSearch[]>([]);
  const s = t.market.saved;

  const load = useCallback(async () => {
    if (!supabase || !uid) return;
    const [fav, saved] = await Promise.all([
      supabase.from("favourites").select(`created_at, listing:marketplace_listings(${cardColumns})`).eq("user_id", uid)
        .order("created_at", { ascending: false }),
      supabase.from("saved_searches").select("id, kind, name, query").eq("user_id", uid).order("created_at", { ascending: false }),
    ]);
    const listings = ((fav.data ?? []) as unknown as { listing: CardListing | null }[])
      .map((f) => f.listing)
      .filter((l): l is CardListing => !!l && liveStatuses.includes(l.status) && !!l.expires_at && new Date(l.expires_at) > new Date());
    setFavourites(listings);
    setSearches((saved.data ?? []) as SavedSearch[]);
  }, [supabase, uid]);

  useEffect(() => {
    if (uid === null) router.replace(href(locale, "account/sign-in"));
    else void load();
  }, [uid, load, router, locale]);

  if (!supabase) return <Notice tone="info">{t.market.unavailable}</Notice>;
  if (!favourites) return <p className="mt-4 text-slate-600">{t.admin.common.loading}</p>;

  return (
    <div className="mt-4 space-y-8">
      <section aria-labelledby="fav-heading">
        <h2 id="fav-heading" className="text-lg font-bold text-sea-900">{s.favourites}</h2>
        {favourites.length === 0 ? (
          <p className="mt-2 text-slate-600">{s.noFavourites}</p>
        ) : (
          <ul className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {favourites.map((l) => <ListingCard key={l.id} listing={l} t={t} locale={locale} supabase={supabase} />)}
          </ul>
        )}
      </section>
      <section aria-labelledby="searches-heading">
        <h2 id="searches-heading" className="text-lg font-bold text-sea-900">{s.searches}</h2>
        <p className="mt-1 text-sm text-slate-600">{s.alertsOff}</p>
        {searches.length === 0 ? (
          <p className="mt-2 text-slate-600">{s.noSearches}</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {searches.map((search) => (
              <li key={search.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white p-3 shadow-sm ring-1 ring-slate-200">
                <span>
                  <span className="font-semibold">{search.name}</span>{" "}
                  <span className="text-sm text-slate-600">· {t.market.kinds[search.kind]}</span>
                </span>
                <span className="flex gap-2">
                  <Link href={`${href(locale, kindSlug[search.kind])}?${new URLSearchParams(search.query).toString()}`}
                    className="rounded-md bg-teal-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-teal-700">
                    {s.run}
                  </Link>
                  <button type="button" className={buttonSecondary}
                    onClick={async () => { await supabase.from("saved_searches").delete().eq("id", search.id); await load(); }}>
                    {s.delete}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
