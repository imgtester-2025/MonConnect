"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import Link from "next/link";
import { useEffect, useState } from "react";
import { IllustrativePhoto, PhotoCreditLine } from "@/components/content-photo";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { illustration, listingTheme } from "@/lib/illustrations";
import { formatPrice, type Condition, type ListingKind, type ListingStatus, type PriceType } from "@/lib/marketplace/model";
import { href } from "@/lib/routes";

export const LISTING_IMAGES_BUCKET = "listing-images";

/** Columns used by listing cards. Every query goes through row-level security. */
export const cardColumns =
  "id, kind, title, price_pence, price_type, business_seller, condition, status, published_at, expires_at, origin, " +
  "category:categories(slug, name_en, name_cy), locality:locations(name_en, name_cy), images:listing_images(storage_path, position)";

export interface Named {
  name_en: string;
  name_cy: string;
}

export interface CardListing {
  id: string;
  kind: ListingKind;
  title: string;
  price_pence: number | null;
  price_type: PriceType | null;
  business_seller: boolean;
  condition: Condition;
  status: ListingStatus;
  published_at: string | null;
  expires_at: string | null;
  origin: "genuine" | "demo";
  category: (Named & { slug: string }) | null;
  locality: Named | null;
  images: { storage_path: string; position: number }[];
}

export function localName(n: Named | null | undefined, locale: Locale): string {
  if (!n) return "";
  return locale === "cy" ? n.name_cy : n.name_en;
}

export function imageUrl(supabase: SupabaseClient, path: string): string {
  return supabase.storage.from(LISTING_IMAGES_BUCKET).getPublicUrl(path).data.publicUrl;
}

export function listingHref(locale: Locale, id: string): string {
  return `${href(locale, "listing")}?id=${encodeURIComponent(id)}`;
}

export function formatDay(value: string | null | undefined, locale: Locale): string {
  if (!value) return "";
  return new Intl.DateTimeFormat(locale === "cy" ? ["cy-GB", "en-GB"] : "en-GB", { dateStyle: "medium" }).format(new Date(value));
}

/** The signed-in member's id, null when signed out, undefined while checking. */
export function useMemberId(supabase: SupabaseClient | null): string | null | undefined {
  const [uid, setUid] = useState<string | null | undefined>(supabase ? undefined : null);
  useEffect(() => {
    if (!supabase) return;
    let active = true;
    supabase.auth.getUser().then(({ data }) => active && setUid(data.user?.id ?? null));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => setUid(session?.user.id ?? null));
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [supabase]);
  return uid;
}

export function DemoBadge({ t }: { t: Dictionary }) {
  return (
    <span className="inline-block rounded bg-amber-900 px-1.5 py-0.5 text-xs font-bold uppercase tracking-wide text-amber-50">
      {t.demo.badge}
    </span>
  );
}

export function StatusBadge({ t, status }: { t: Dictionary; status: ListingStatus }) {
  const tone =
    status === "published" ? "bg-teal-100 text-teal-800"
    : status === "reserved" || status === "awaiting_approval" ? "bg-amber-100 text-amber-900"
    : status === "rejected" || status === "removed" ? "bg-alert-100 text-alert-700"
    : "bg-slate-100 text-slate-700";
  return <span className={`inline-block rounded px-1.5 py-0.5 text-xs font-semibold ${tone}`}>{t.market.statuses[status]}</span>;
}

export function BusinessBadge({ t }: { t: Dictionary }) {
  return <span className="inline-block rounded bg-sea-900 px-1.5 py-0.5 text-xs font-semibold text-white">{t.market.detail.businessSeller}</span>;
}

export function Price({ t, locale, kind, pence, type }: {
  t: Dictionary; locale: Locale; kind: ListingKind; pence: number | null; type: PriceType | null;
}) {
  if (kind === "freebay" || pence === null) return <span>{t.market.free}</span>;
  return (
    <span>
      {formatPrice(pence, locale)}
      {type === "offers" && <span className="ml-1 text-sm font-normal text-slate-600">{t.market.offers}</span>}
    </span>
  );
}

export function ListingCard({ listing, t, locale, supabase }: {
  listing: CardListing; t: Dictionary; locale: Locale; supabase: SupabaseClient;
}) {
  const first = [...listing.images].sort((a, b) => a.position - b.position)[0];
  const standIn = illustration(listingTheme(listing.category?.slug), listing.id);
  return (
    <li className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200 transition hover:shadow-md">
      <Link href={listingHref(locale, listing.id)} className="block focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600">
        {first ? (
          // eslint-disable-next-line @next/next/no-img-element -- member photos from storage; static export has no optimiser
          <img src={imageUrl(supabase, first.storage_path)} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover" />
        ) : (
          <IllustrativePhoto photo={standIn} t={t} className="aspect-[4/3] w-full" sizes="(min-width: 1024px) 18rem, (min-width: 640px) 50vw, 100vw" />
        )}
        <div className="space-y-1 p-3">
          <div className="flex flex-wrap gap-1">
            {listing.origin === "demo" && <DemoBadge t={t} />}
            {listing.status === "reserved" && <StatusBadge t={t} status="reserved" />}
            {listing.business_seller && <BusinessBadge t={t} />}
          </div>
          <p className="line-clamp-2 font-semibold text-sea-900">{listing.title}</p>
          <p className="text-lg font-bold text-teal-700">
            <Price t={t} locale={locale} kind={listing.kind} pence={listing.price_pence} type={listing.price_type} />
          </p>
          <p className="text-sm text-slate-600">
            {localName(listing.locality, locale)}
            {listing.published_at && <> · {formatDay(listing.published_at, locale)}</>}
          </p>
        </div>
      </Link>
      {!first && <PhotoCreditLine photo={standIn} t={t} className="block truncate px-3 pb-2 text-[11px] text-slate-500" />}
    </li>
  );
}

export function SignInPrompt({ locale, text }: { locale: Locale; text: string }) {
  return (
    <p className="rounded-md bg-sand-100 p-3 text-sm">
      <Link href={href(locale, "account/sign-in")} className="font-semibold text-teal-700 underline">{text}</Link>
    </p>
  );
}

export function countLabel(t: Dictionary, count: number): string {
  return count === 1 ? t.market.oneResult : format(t.market.results, { count });
}

export const fieldLabel = "block text-sm font-medium text-slate-800";
