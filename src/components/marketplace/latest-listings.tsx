"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { cardColumns, DemoBadge, listingHref, localName, Price, type CardListing } from "@/components/marketplace/shared";
import type { Dictionary, Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

/** Newest live listings from both marketplaces for the homepage. Real rows only; nothing is padded. */
export function LatestListings({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const [rows, setRows] = useState<CardListing[] | null>(supabase ? null : []);

  useEffect(() => {
    if (!supabase) return;
    supabase.from("marketplace_listings").select(cardColumns).in("status", ["published", "reserved"])
      .gt("expires_at", new Date().toISOString()).order("published_at", { ascending: false }).limit(5)
      .then(({ data }) => setRows((data ?? []) as unknown as CardListing[]));
  }, [supabase]);

  if (rows === null) return <p className="mt-2 text-slate-500">{t.admin.common.loading}</p>;
  if (rows.length === 0) return <p className="mt-2 text-slate-700">{t.home.latestListingsEmpty}</p>;
  return (
    <>
      <ul className="mt-3 divide-y divide-slate-100">
        {rows.map((l) => (
          <li key={l.id}>
            <Link href={listingHref(locale, l.id)} className="flex items-baseline justify-between gap-3 py-2 hover:text-teal-700">
              <span>
                <span className="font-medium">{l.title}</span> {l.origin === "demo" && <DemoBadge t={t} />}
                <span className="block text-sm text-slate-500">{t.market.kinds[l.kind]} · {localName(l.locality, locale)}</span>
              </span>
              <span className="shrink-0 font-semibold text-teal-700">
                <Price t={t} locale={locale} kind={l.kind} pence={l.price_pence} type={null} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-3 flex gap-4 text-sm font-semibold">
        <Link href={href(locale, "freebay")} className="text-teal-700 underline">{t.nav.freebay}</Link>
        <Link href={href(locale, "for-sale")} className="text-teal-700 underline">{t.nav.forSale}</Link>
      </p>
    </>
  );
}
