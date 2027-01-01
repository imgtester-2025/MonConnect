"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { businessHref, businessImageUrl } from "@/components/business/shared";
import { cardColumns, DemoBadge, imageUrl, listingHref, localName, Price, type CardListing } from "@/components/marketplace/shared";
import { useSiteState } from "@/components/site-state";
import type { Dictionary, Locale } from "@/lib/i18n";
import { listingKinds } from "@/lib/marketplace/model";
import { marketState, shareOut, type ShopProduct } from "@/lib/marketplace/open";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

const PLACES = 6;

interface Row { key: string; to: string; title: string; demo: boolean; about: string; price: React.ReactNode; image: string | null }

/**
 * The homepage's newest listings, with products from shops' own pages. Real rows only; nothing is padded.
 * The title names just what is open or showing, and the section goes when there is nothing it could hold.
 */
export function LatestListings({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const { markets } = useSiteState();
  const state = marketState(markets);
  const [listings, setListings] = useState<CardListing[] | null>(supabase ? null : []);
  const [products, setProducts] = useState<ShopProduct[] | null>(supabase ? null : []);

  useEffect(() => {
    if (!supabase) return;
    void supabase.rpc("shop_products", { p_limit: PLACES }).then(({ data }) => setProducts((data ?? []) as ShopProduct[]));
  }, [supabase]);

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    const kinds = listingKinds.filter((k) => state === "both" || state === k);
    if (!kinds.length) return setListings([]);
    void supabase.from("marketplace_listings").select(cardColumns).in("kind", kinds).in("status", ["published", "reserved"])
      .gt("expires_at", new Date().toISOString()).order("published_at", { ascending: false }).limit(PLACES)
      .then(({ data }) => active && setListings((data ?? []) as unknown as CardListing[]));
    return () => {
      active = false;
    };
  }, [supabase, state]);

  const loading = listings === null || products === null;
  const shops = !!products?.length;
  if (state === "none" && !shops) return null;

  const listingRows = (listings ?? []).map((l): Row => {
    const photo = [...l.images].sort((a, b) => a.position - b.position)[0];
    return {
      key: l.id, to: listingHref(locale, l.id), title: l.title, demo: l.origin === "demo",
      about: [t.market.kinds[l.kind], localName(l.locality, locale)].filter(Boolean).join(" · "),
      price: <Price t={t} locale={locale} kind={l.kind} pence={l.price_pence} type={null} />,
      image: photo ? imageUrl(supabase!, photo.storage_path) : null,
    };
  });
  const productRows = (products ?? []).map((p): Row => ({
    key: p.id, to: businessHref(locale, p.shop.slug), title: p.name, demo: p.origin === "demo",
    about: [p.shop.name, localName(p.locality, locale)].filter(Boolean).join(" · "),
    price: p.price_text, image: p.image_path ? businessImageUrl(supabase!, p.image_path) : null,
  }));
  const rows = shareOut(listingRows, productRows, PLACES);
  const wording = t.market.site[state];
  const link = "text-teal-700 underline";

  return (
    <section aria-labelledby="listings-heading" data-latest={state} className="rounded-2xl border-t-8 border-sun-400 bg-white p-6 shadow-sm">
      <h2 id="listings-heading" className="text-2xl text-sea-900">{shops ? wording.latestWithShops : wording.latest}</h2>
      {loading ? <p className="mt-2 text-slate-500">{t.admin.common.loading}</p>
        : rows.length === 0 ? <p className="mt-2 text-slate-700">{t.home.latestListingsEmpty}</p> : (
          <>
            <ul className="mt-3 divide-y divide-slate-100">
              {rows.map((r) => (
                <li key={r.key}>
                  <Link href={r.to} className="flex items-center gap-3 py-2 hover:text-teal-700">
                    {r.image ? (
                      // eslint-disable-next-line @next/next/no-img-element -- photos from storage; static export has no optimiser
                      <img src={r.image} alt="" loading="lazy" className="size-14 shrink-0 rounded-lg object-cover" />
                    ) : rows.some((x) => x.image) && (
                      <span aria-hidden="true" className="flex size-14 shrink-0 items-center justify-center rounded-lg bg-sand-100 text-sea-800">
                        <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M4 12V4h8l8 8-8 8zM8.5 8.5h.01" />
                        </svg>
                      </span>
                    )}
                    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                      <span className="font-medium">{r.title}</span> {r.demo && <DemoBadge t={t} />}
                      <span className="block text-sm text-slate-600">{r.about}</span>
                    </span>
                    {r.price && <span className="max-w-[40%] shrink-0 text-right font-semibold text-teal-700 [overflow-wrap:anywhere]">{r.price}</span>}
                  </Link>
                </li>
              ))}
            </ul>
            <p className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm font-semibold">
              {markets.freebay && <Link href={href(locale, "freebay")} className={link}>{t.nav.freebay}</Link>}
              {markets.for_sale && <Link href={href(locale, "for-sale")} className={link}>{t.nav.forSale}</Link>}
              {shops && <Link href={href(locale, "businesses")} className={link}>{t.nav.businesses}</Link>}
            </p>
          </>
        )}
    </section>
  );
}
