"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Notice } from "@/components/auth/field";
import { DemoBadge, formatDay } from "@/components/marketplace/shared";
import { RatingLine, ReviewForm, Reviews } from "@/components/reviews/reviews";
import { usePageMeta } from "@/components/use-page-meta";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import type { Criterion, ReviewSummary } from "@/lib/reviews";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

interface MemberProfile {
  display_name: string;
  locality_en: string | null;
  locality_cy: string | null;
  member_since: string;
  confirmed_exchanges: number;
  live_listings: number;
  origin: "demo" | "genuine";
}

/** A member's public reputation: genuine facts and reviews from confirmed exchanges only. */
export function MemberPage({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const id = useSearchParams().get("id");
  const d = t.market.detail;
  const [m, setM] = useState<MemberProfile | null | undefined>(undefined);
  useEffect(() => {
    if (!supabase || !id) return setM(null);
    void supabase.rpc("marketplace_member_profile", { p_user: id }).then(({ data }) => setM(((data ?? []) as MemberProfile[])[0] ?? null));
  }, [supabase, id]);
  if (!supabase) return <Notice tone="info">{t.travel.unavailable}</Notice>;
  if (m === undefined) return <p className="text-slate-600">{t.travel.loading}</p>;
  if (m === null || !id) return <Notice tone="info">{t.reviews.noReviewsMember}</Notice>;
  const area = locale === "cy" ? m.locality_cy : m.locality_en;
  return (
    <div className="space-y-4">
      <section className="rounded-xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
        <h1 className="text-3xl font-bold text-sea-900">{m.display_name} {m.origin === "demo" && <DemoBadge t={t} />}</h1>
        <ul className="mt-2 space-y-1 text-slate-700">
          {area && <li>{area}</li>}
          <li>{format(d.memberSince, { date: formatDay(m.member_since, locale) })}</li>
          <li>{m.confirmed_exchanges === 0 ? d.noExchanges : m.confirmed_exchanges === 1 ? d.exchangesOne : format(d.exchanges, { count: m.confirmed_exchanges })}</li>
        </ul>
        <p className="mt-2 text-xs text-slate-500">{d.exchangeNote}</p>
      </section>
      <Reviews target="member" id={id} locale={locale} t={t} member />
    </div>
  );
}

interface Operator {
  id: string;
  name: string;
  name_cy: string | null;
  mode: keyof Dictionary["reviews"]["modes"];
  website: string | null;
}

/** "Rate your journey": the operators serving the island, each with its rating. */
export function OperatorList({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const [ops, setOps] = useState<(Operator & { summary: ReviewSummary | null })[] | null>(null);
  useEffect(() => {
    if (!supabase) return;
    void supabase.from("transport_operators").select("id, name, name_cy, mode, website").order("mode").order("name").then(async ({ data }) => {
      const list = (data ?? []) as Operator[];
      const sums = await Promise.all(list.map((o) => supabase.rpc("review_summary", { p_target: "operator", p_id: o.id })));
      setOps(list.map((o, i) => ({ ...o, summary: (sums[i].data as ReviewSummary) ?? null })));
    });
  }, [supabase]);
  if (!supabase || !ops || ops.length === 0) return null;
  return (
    <section id="operators" className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:p-6" aria-labelledby="operators-heading">
      <h2 id="operators-heading" className="text-xl font-bold text-sea-900">{t.reviews.operatorsTitle}</h2>
      <p className="mt-1 text-sm text-slate-600">{t.reviews.operatorsIntro}</p>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {ops.map((o) => (
          <li key={o.id}>
            <Link href={`${href(locale, "operator")}?id=${o.id}`} data-operator={o.name}
              className="block rounded-lg p-3 ring-1 ring-slate-200 hover:ring-teal-600 focus-visible:ring-2 focus-visible:ring-teal-600">
              <span className="block font-semibold text-sea-900">{(locale === "cy" && o.name_cy) || o.name}</span>
              <span className="block text-sm text-slate-600">{t.reviews.modes[o.mode]}</span>
              <RatingLine summary={o.summary} t={t} locale={locale} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function OperatorPage({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const id = useSearchParams().get("id");
  const [o, setO] = useState<Operator | null | undefined>(undefined);
  useEffect(() => {
    if (!supabase || !id) return setO(null);
    void supabase.from("transport_operators").select("id, name, name_cy, mode, website").eq("id", id).maybeSingle().then(({ data }) => setO((data as Operator) ?? null));
  }, [supabase, id]);
  usePageMeta({ locale, path: "operator", param: "id", value: id, title: o && format(t.reviews.operatorPage, { name: (locale === "cy" && o.name_cy) || o.name }) });

  if (!supabase) return <Notice tone="info">{t.travel.unavailable}</Notice>;
  if (o === undefined) return <p className="text-slate-600">{t.travel.loading}</p>;
  const back = <Link href={`${href(locale, "travel")}#operators`} className="text-sm font-semibold text-teal-700 underline">← {t.reviews.operatorBack}</Link>;
  if (o === null) return <div className="space-y-4">{back}<Notice tone="info">{t.reviews.operatorNotFound}</Notice></div>;
  const name = (locale === "cy" && o.name_cy) || o.name;
  return (
    <div className="space-y-4">
      {back}
      <section className="rounded-xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
        <span className="rounded bg-sea-100 px-1.5 py-0.5 text-xs font-semibold text-sea-900">{t.reviews.modes[o.mode]}</span>
        <h1 className="mt-2 text-3xl font-bold text-sea-900">{format(t.reviews.operatorPage, { name })}</h1>
        {o.website && <a href={o.website} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block font-semibold text-teal-700 underline">{t.reviews.website}</a>}
      </section>
      <Reviews target="operator" id={o.id} locale={locale} t={t} />
    </div>
  );
}

interface PendingExchange {
  exchange_id: string;
  listing_title: string;
  other: string | null;
  confirmed_at: string;
}

/** Exchanges the member can still review, each with its form. Shows nothing when there are none. */
export function PendingExchangeReviews({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const [items, setItems] = useState<PendingExchange[]>([]);
  const [criteria, setCriteria] = useState<Criterion[]>([]);
  const [days, setDays] = useState(14);
  const [open, setOpen] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!supabase) return;
    void supabase.rpc("reviews_pending_exchanges").then(({ data }) => setItems((data ?? []) as PendingExchange[]));
    void supabase.from("review_criteria").select("criteria_set, key, label_en, label_cy, sort").eq("criteria_set", "member").eq("active", true).order("sort")
      .then(({ data }) => setCriteria((data ?? []) as Criterion[]));
    void supabase.from("site_settings").select("value").eq("key", "reviews.exchange_window_days").maybeSingle().then(({ data }) => data && setDays(Number(data.value) || 14));
  }, [supabase, tick]);
  if (!supabase || items.length === 0) return null;
  const r = t.reviews;
  const other = (x: PendingExchange) => x.other ?? t.market.inbox.deletedMember;
  return (
    <section className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-slate-200" aria-labelledby="pending-reviews" data-pending-reviews>
      <h2 id="pending-reviews" className="text-lg font-bold text-sea-900">{r.pendingTitle}</h2>
      <p className="mt-1 text-sm text-slate-600">{format(r.pendingIntro, { days })}</p>
      <ul className="mt-3 divide-y divide-slate-100">
        {items.map((x) => (
          <li key={x.exchange_id} className="py-3">
            <p>{format(r.pendingItem, { title: x.listing_title, other: other(x) })}</p>
            {open === x.exchange_id ? (
              <ReviewForm target="member" id={x.exchange_id} locale={locale} t={t} criteria={criteria} signedIn startOpen
                onSaved={() => { setOpen(null); setTick((n) => n + 1); }} />
            ) : (
              <button type="button" className="mt-2 rounded-md bg-teal-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-teal-800"
                onClick={() => setOpen(x.exchange_id)}>{format(r.reviewMember, { other: other(x) })}</button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
