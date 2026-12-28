"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import Link from "next/link";
import { DemoBadge, localName, type Named } from "@/components/marketplace/shared";
import type { DirectoryStatus } from "@/lib/business/model";
import type { Dictionary, Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { byLabel, byName } from "@/lib/sort";

export const BUSINESS_IMAGES_BUCKET = "business-images";
export const AD_CREATIVES_BUCKET = "ad-creatives";

export interface Option extends Named {
  id: string;
  slug: string;
}

export interface CategoryOption extends Option {
  module: "businesses" | "eat_drink";
}

/** Columns used by directory cards. Every query goes through row-level security. */
export const businessCardColumns =
  "id, slug, name, summary, is_mainland, serves_whole_island, origin, logo_path, founding_business, unclaimed, " +
  "category:categories(slug, name_en, name_cy), locality:locations(name_en, name_cy)";

export interface BusinessCardRow {
  id: string;
  slug: string;
  name: string;
  summary: string | null;
  is_mainland: boolean;
  serves_whole_island: boolean;
  origin: "genuine" | "demo";
  logo_path: string | null;
  founding_business: boolean;
  unclaimed: boolean;
  category: (Named & { slug: string }) | null;
  locality: Named | null;
}

export function businessImageUrl(supabase: SupabaseClient, path: string): string {
  return supabase.storage.from(BUSINESS_IMAGES_BUCKET).getPublicUrl(path).data.publicUrl;
}

export function creativeStorageUrl(supabase: SupabaseClient, path: string): string {
  return supabase.storage.from(AD_CREATIVES_BUCKET).getPublicUrl(path).data.publicUrl;
}

export function businessHref(locale: Locale, slug: string): string {
  return `${href(locale, "business")}?slug=${encodeURIComponent(slug)}`;
}

/** Where somebody from a business we listed starts to join. */
export function joinHref(locale: Locale, slug: string): string {
  return `${href(locale, "account/business")}?org=new&listing=${encodeURIComponent(slug)}`;
}

export function manageHref(locale: Locale, orgId: string, tab?: string): string {
  return `${href(locale, "account/business")}?org=${encodeURIComponent(orgId)}${tab ? `&tab=${tab}` : ""}`;
}

/** Loads the category and locality options used by the directory and the editor. */
export async function loadBusinessOptions(supabase: SupabaseClient): Promise<{ categories: CategoryOption[]; localities: Option[] }> {
  const [c, l] = await Promise.all([
    supabase.from("categories").select("id, slug, module, name_en, name_cy")
      .in("module", ["businesses", "eat_drink"]).eq("active", true).eq("prohibited", false).order("sort_order"),
    supabase.from("locations").select("id, slug, name_en, name_cy").in("kind", ["town", "village"]).eq("on_anglesey", true).order("name_en"),
  ]);
  return { categories: (c.data ?? []) as CategoryOption[], localities: (l.data ?? []) as Option[] };
}

export function CategorySelect({ t, locale, categories, value, onChange, id, emptyLabel }: {
  t: Dictionary; locale: Locale; categories: CategoryOption[]; value: string; onChange: (v: string) => void;
  id?: string; emptyLabel: string;
}) {
  const d = t.business.directory;
  const groups: [string, CategoryOption[]][] = [
    [d.groupBusinesses, categories.filter((c) => c.module === "businesses")],
    [d.groupEatDrink, categories.filter((c) => c.module === "eat_drink")],
  ];
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-teal-600">
      <option value="">{emptyLabel}</option>
      {byLabel(groups, ([label]) => label, locale).map(([label, items]) => (
        <optgroup key={label} label={label}>
          {byName(items, locale).map((c) => <option key={c.id} value={c.id}>{localName(c, locale)}</option>)}
        </optgroup>
      ))}
    </select>
  );
}

export function DirectoryStatusBadge({ t, status }: { t: Dictionary; status: DirectoryStatus }) {
  const tone =
    status === "published" ? "bg-teal-100 text-teal-800"
    : status === "pending" ? "bg-amber-100 text-amber-900"
    : status === "suspended" ? "bg-alert-100 text-alert-700"
    : "bg-slate-100 text-slate-700";
  return <span className={`inline-block rounded px-1.5 py-0.5 text-xs font-semibold ${tone}`}>{t.business.dashboard.statuses[status]}</span>;
}

export function BusinessCard({ row, t, locale, supabase }: { row: BusinessCardRow; t: Dictionary; locale: Locale; supabase: SupabaseClient }) {
  const d = t.business.directory;
  // A coloured edge and initial for businesses that have joined; the directory page has the key.
  const joined = !row.unclaimed;
  return (
    <li data-joined={joined} className={`overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200 transition hover:shadow-md ${joined ? "border-l-4 border-teal-600" : ""}`}>
      <Link href={businessHref(locale, row.slug)} className="flex h-full gap-3 p-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600">
        {row.logo_path ? (
          // eslint-disable-next-line @next/next/no-img-element -- business logo from storage; static export has no optimiser
          <img src={businessImageUrl(supabase, row.logo_path)} alt="" loading="lazy" className="h-14 w-14 shrink-0 rounded-lg object-cover" />
        ) : (
          <span aria-hidden="true" className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-lg text-xl font-bold ${joined ? "bg-teal-100 text-teal-800" : "bg-slate-100 text-slate-600"}`}>
            {row.name.replace(/^Demo:\s*/, "").charAt(0).toUpperCase()}
          </span>
        )}
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap gap-1">
            {row.origin === "demo" && <DemoBadge t={t} />}
            {row.founding_business && <span data-founding-badge className="rounded bg-sun-300 px-1.5 py-0.5 text-xs font-semibold text-sea-900">{t.founding.badge}</span>}
            {row.is_mainland && <span className="rounded bg-sea-100 px-1.5 py-0.5 text-xs font-semibold text-sea-800">{d.mainland}</span>}
          </div>
          <p className="font-semibold text-sea-900">{row.name}{joined && <span className="sr-only"> ({t.listings.joined})</span>}</p>
          <p className="text-sm text-slate-600">
            {localName(row.category, locale)}
            {row.locality && <> · {localName(row.locality, locale)}</>}
          </p>
          {row.summary && <p className="line-clamp-2 text-sm text-slate-700">{row.summary}</p>}
          {row.serves_whole_island && <p className="text-xs text-teal-700">{d.servesWholeIsland}</p>}
        </div>
      </Link>
    </li>
  );
}
