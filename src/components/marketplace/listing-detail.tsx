"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AdSlot } from "@/components/business/ad-slot";
import { inputClass, Notice } from "@/components/auth/field";
import { buttonPrimary, buttonSecondary } from "@/components/admin/ui";
import {
  BusinessBadge, DemoBadge, fieldLabel, formatDay, imageUrl, localName, Price, SignInPrompt, StatusBadge, useMemberId,
  type CardListing,
} from "@/components/marketplace/shared";
import { usePageMeta } from "@/components/use-page-meta";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { kindSlug, reportReasons, type ReportReason } from "@/lib/marketplace/model";
import { IllustrativePhoto, PhotoCreditLine } from "@/components/content-photo";
import { illustration, listingTheme } from "@/lib/illustrations";
import { href } from "@/lib/routes";
import { RatingLine } from "@/components/reviews/reviews";
import type { ReviewSummary } from "@/lib/reviews";
import { byLabel } from "@/lib/sort";
import { getSupabase } from "@/lib/supabase/client";

interface DetailListing extends CardListing {
  seller_id: string;
  description: string;
  collection_available: boolean;
  delivery_available: boolean;
}

interface SellerProfile {
  display_name: string;
  locality_en: string | null;
  locality_cy: string | null;
  member_since: string;
  confirmed_exchanges: number;
  live_listings: number;
  origin: "genuine" | "demo";
}

export function ListingDetail({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const id = useSearchParams().get("id") ?? "";
  const uid = useMemberId(supabase);
  const [listing, setListing] = useState<DetailListing | null | undefined>(undefined);
  const [seller, setSeller] = useState<SellerProfile | null>(null);
  const [photo, setPhoto] = useState(0);
  const m = t.market;

  useEffect(() => {
    if (!supabase) return;
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      setListing(null);
      return;
    }
    (async () => {
      const { data } = await supabase
        .from("marketplace_listings")
        .select(
          "id, kind, title, description, price_pence, price_type, business_seller, condition, status, published_at, expires_at, origin, seller_id, " +
          "collection_available, delivery_available, category:categories(slug, name_en, name_cy), locality:locations(name_en, name_cy), " +
          "images:listing_images(storage_path, position)",
        )
        .eq("id", id)
        .maybeSingle();
      const row = data as unknown as DetailListing | null;
      setListing(row);
      if (row) {
        const profile = await supabase.rpc("marketplace_member_profile", { p_user: row.seller_id });
        setSeller(((profile.data as SellerProfile[] | null) ?? [])[0] ?? null);
      }
    })();
  }, [supabase, id]);

  const live = !!listing && (listing.status === "published" || listing.status === "reserved") &&
    !!listing.expires_at && new Date(listing.expires_at) > new Date();
  usePageMeta({ locale, path: "listing", param: "id", value: id, title: listing && (live ? listing.title : null), description: listing?.description });

  if (!supabase) return <Notice tone="info">{m.unavailable}</Notice>;
  if (listing === undefined) return <p className="text-slate-600">{t.admin.common.loading}</p>;
  if (!listing) {
    return (
      <div className="rounded-xl bg-white p-6 shadow-sm">
        <p>{m.detail.notFound}</p>
        <Link href={href(locale, "freebay")} className="mt-3 inline-block font-semibold text-teal-700 underline">{m.detail.back}</Link>
      </div>
    );
  }

  const images = [...listing.images].sort((a, b) => a.position - b.position);
  const own = uid === listing.seller_id;
  const standIn = illustration(listingTheme(listing.category?.slug), listing.id);

  return (
    <article className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-4">
        <Link href={href(locale, kindSlug[listing.kind])} className="text-sm font-semibold text-teal-700 underline">
          ← {m.kinds[listing.kind]}
        </Link>
        <div className="overflow-hidden rounded-xl bg-white shadow-sm">
          {images.length ? (
            <figure>
              {/* eslint-disable-next-line @next/next/no-img-element -- member photo from storage */}
              <img src={imageUrl(supabase, images[photo].storage_path)} alt={listing.title}
                className="max-h-[32rem] w-full bg-slate-100 object-contain" />
              {images.length > 1 && (
                <figcaption className="flex flex-wrap items-center gap-2 p-3">
                  <span className="sr-only">{format(m.detail.photo, { n: photo + 1, total: images.length })}</span>
                  {images.map((img, i) => (
                    <button key={img.storage_path} type="button" onClick={() => setPhoto(i)} aria-pressed={i === photo}
                      aria-label={format(m.detail.photo, { n: i + 1, total: images.length })}
                      className={`h-14 w-14 overflow-hidden rounded ring-2 ${i === photo ? "ring-teal-600" : "ring-transparent"}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element -- thumbnail */}
                      <img src={imageUrl(supabase, img.storage_path)} alt="" className="h-full w-full object-cover" />
                    </button>
                  ))}
                </figcaption>
              )}
            </figure>
          ) : (
            <figure>
              <IllustrativePhoto photo={standIn} t={t} className="aspect-[4/3] w-full sm:aspect-[2/1]" sizes="(min-width: 1024px) 48rem, 100vw" eager />
              <figcaption className="flex flex-wrap gap-x-3 px-4 py-2 text-xs text-slate-600">
                <span className="font-semibold">{m.detail.noPhoto}</span>
                <PhotoCreditLine photo={standIn} t={t} />
              </figcaption>
            </figure>
          )}
        </div>
        <div className="rounded-xl bg-white p-6 shadow-sm">
          <div className="flex flex-wrap gap-2">
            {listing.origin === "demo" && <DemoBadge t={t} />}
            {listing.status !== "published" && <StatusBadge t={t} status={listing.status} />}
            {listing.business_seller && <BusinessBadge t={t} />}
          </div>
          <h1 className="mt-2 text-3xl font-bold text-sea-900">{listing.title}</h1>
          <p className="mt-2 text-2xl font-bold text-teal-700">
            <Price t={t} locale={locale} kind={listing.kind} pence={listing.price_pence} type={listing.price_type} />
          </p>
          <p className="mt-1 text-sm text-slate-600">
            {listing.published_at && format(m.detail.posted, { date: formatDay(listing.published_at, locale) })}
            {live && listing.expires_at && <> · {format(m.detail.expires, { date: formatDay(listing.expires_at, locale) })}</>}
          </p>
          {listing.business_seller && <p className="mt-2 text-sm text-slate-700">{m.detail.businessNote}</p>}
          <p className="mt-4 whitespace-pre-wrap text-slate-800">{listing.description}</p>
          <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            <dt className="font-medium">{m.detail.category}</dt>
            <dd>{localName(listing.category, locale)}</dd>
            <dt className="font-medium">{m.detail.condition}</dt>
            <dd>{m.conditions[listing.condition]}</dd>
            <dt className="font-medium">{m.detail.area}</dt>
            <dd>
              {localName(listing.locality, locale)}
              <span className="block text-xs text-slate-500">{m.detail.areaNote}</span>
            </dd>
          </dl>
          <ul className="mt-4 flex flex-wrap gap-2 text-sm">
            {listing.collection_available && <li className="rounded bg-sand-100 px-2 py-1">{m.detail.collection}</li>}
            {listing.delivery_available && <li className="rounded bg-sand-100 px-2 py-1">{m.detail.delivery}</li>}
          </ul>
        </div>
      </div>

      <aside className="space-y-4">
        {seller && <SellerCard seller={seller} memberId={listing.seller_id} t={t} locale={locale} />}
        <div className="space-y-3 rounded-xl bg-white p-5 shadow-sm">
          {own ? (
            <>
              <p>{m.detail.yourListing}</p>
              <Link href={`${href(locale, "account/listings/edit")}?id=${listing.id}`} className={buttonPrimary}>{m.detail.manage}</Link>
            </>
          ) : uid === null ? (
            <SignInPrompt locale={locale} text={m.detail.signInToMessage} />
          ) : uid && live ? (
            <ContactSeller listingId={listing.id} t={t} locale={locale} />
          ) : null}
          {!live && !own && <p className="text-sm text-slate-600">{m.inbox.listingGone}</p>}
          {uid && !own && <FavouriteButton listingId={listing.id} uid={uid} t={t} />}
        </div>
        {listing.kind === "for_sale" && (
          <p role="note" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">{m.noPayments}</p>
        )}
        <p className="rounded-lg bg-white p-4 text-sm shadow-sm">
          {m.inbox.safety}{" "}
          <Link href={href(locale, "marketplace-safety")} className="font-semibold text-teal-700 underline">{m.safetyLink}</Link>
        </p>
        {uid && !own && <ReportListing listingId={listing.id} locale={locale} t={t} />}
        <AdSlot placement="sidebar" t={t} desktopOnly />
      </aside>
    </article>
  );
}

function SellerCard({ seller, memberId, t, locale }: { seller: SellerProfile; memberId: string; t: Dictionary; locale: Locale }) {
  const d = t.market.detail;
  const supabase = getSupabase();
  const [reviews, setReviews] = useState<ReviewSummary | null>(null);
  useEffect(() => {
    void supabase?.rpc("marketplace_member_reviews", { p_user: memberId }).then(({ data }) => setReviews(data as ReviewSummary));
  }, [supabase, memberId]);
  const area = locale === "cy" ? seller.locality_cy : seller.locality_en;
  return (
    <section className="rounded-xl bg-white p-5 shadow-sm" aria-labelledby="seller-heading">
      <h2 id="seller-heading" className="text-sm font-medium text-slate-500">{d.seller}</h2>
      <p className="mt-1 text-lg font-semibold">
        {seller.display_name} {seller.origin === "demo" && <DemoBadge t={t} />}
      </p>
      <ul className="mt-2 space-y-1 text-sm text-slate-700">
        {area && <li>{area}</li>}
        <li>{format(d.memberSince, { date: formatDay(seller.member_since, locale) })}</li>
        <li>{seller.confirmed_exchanges === 0 ? d.noExchanges : seller.confirmed_exchanges === 1 ? d.exchangesOne : format(d.exchanges, { count: seller.confirmed_exchanges })}</li>
        <li>{seller.live_listings === 1 ? d.liveListingsOne : format(d.liveListings, { count: seller.live_listings })}</li>
      </ul>
      <p className="mt-2 text-xs text-slate-500">{d.exchangeNote}</p>
      <p className="mt-2"><RatingLine summary={reviews} t={t} locale={locale} member /></p>
      {reviews && reviews.count > 0 && (
        <Link href={`${href(locale, "member")}?id=${memberId}`} className="text-sm font-semibold text-teal-700 underline">{d.seeReviews}</Link>
      )}
    </section>
  );
}

function ContactSeller({ listingId, t, locale }: { listingId: string; t: Dictionary; locale: Locale }) {
  const supabase = getSupabase()!;
  const router = useRouter();
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [existing, setExisting] = useState<string | null | undefined>(undefined);
  const d = t.market.detail;

  useEffect(() => {
    supabase.from("conversations").select("id").eq("listing_id", listingId).maybeSingle()
      .then(({ data }) => setExisting((data as { id: string } | null)?.id ?? null));
  }, [supabase, listingId]);

  if (existing === undefined) return null;
  if (existing) {
    return <Link href={`${href(locale, "account/messages")}?c=${existing}`} className={buttonPrimary}>{d.viewConversation}</Link>;
  }
  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const { data, error: err } = await supabase.rpc("marketplace_contact_seller", { p_listing: listingId, p_body: body });
        setBusy(false);
        if (err) return setError(err.message);
        router.push(`${href(locale, "account/messages")}?c=${data as string}`);
      }}
    >
      <label className={fieldLabel}>
        {d.message}
        <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={2000} rows={4} required
          placeholder={d.messagePlaceholder} className={inputClass} />
      </label>
      <button type="submit" className={buttonPrimary} disabled={busy || !body.trim()}>{d.send}</button>
      {error && <p role="alert" className="text-sm text-alert-700">{error}</p>}
    </form>
  );
}

function FavouriteButton({ listingId, uid, t }: { listingId: string; uid: string; t: Dictionary }) {
  const supabase = getSupabase()!;
  const [saved, setSaved] = useState<boolean | null>(null);
  const d = t.market.detail;
  const load = useCallback(async () => {
    const { data } = await supabase.from("favourites").select("listing_id").eq("listing_id", listingId).eq("user_id", uid).maybeSingle();
    setSaved(Boolean(data));
  }, [supabase, listingId, uid]);
  useEffect(() => {
    void load();
  }, [load]);
  if (saved === null) return null;
  return (
    <button
      type="button"
      aria-pressed={saved}
      className={buttonSecondary}
      onClick={async () => {
        if (saved) await supabase.from("favourites").delete().eq("listing_id", listingId).eq("user_id", uid);
        else await supabase.from("favourites").insert({ listing_id: listingId });
        await load();
      }}
    >
      {saved ? `★ ${d.unfavourite}` : `☆ ${d.favourite}`}
    </button>
  );
}

function ReportListing({ listingId, locale, t }: { listingId: string; locale: Locale; t: Dictionary }) {
  const supabase = getSupabase()!;
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason>("misleading");
  const [details, setDetails] = useState("");
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const d = t.market.detail;
  if (result?.ok) return <p role="status" className="rounded-lg bg-teal-100 p-3 text-sm text-teal-800">{result.text}</p>;
  if (!open) {
    return <button type="button" className="text-sm text-slate-600 underline" onClick={() => setOpen(true)}>{d.report}</button>;
  }
  return (
    <form
      className="space-y-2 rounded-xl bg-white p-5 shadow-sm"
      onSubmit={async (e) => {
        e.preventDefault();
        const { data: auth } = await supabase.auth.getUser();
        const { error } = await supabase.from("reports").insert({
          reporter_id: auth.user?.id, target_listing_id: listingId, reason, details: details.trim() || null,
        });
        setResult(error ? { ok: false, text: error.message } : { ok: true, text: d.reportSent });
      }}
    >
      <label className={fieldLabel}>
        {d.reportReason}
        <select value={reason} onChange={(e) => setReason(e.target.value as ReportReason)} className={inputClass}>
          {byLabel(reportReasons, (r) => t.market.reportReasons[r], locale).map((r) => <option key={r} value={r}>{t.market.reportReasons[r]}</option>)}
        </select>
      </label>
      <label className={fieldLabel}>
        {d.reportDetails}
        <textarea value={details} onChange={(e) => setDetails(e.target.value)} maxLength={2000} rows={3} className={inputClass} />
      </label>
      <button type="submit" className={buttonSecondary}>{d.reportSend}</button>
      {result && !result.ok && <p role="alert" className="text-sm text-alert-700">{result.text}</p>}
    </form>
  );
}
