"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import { buttonPrimary, buttonSecondary } from "@/components/admin/ui";
import { AdSlot } from "@/components/business/ad-slot";
import {
  BusinessCard, businessCardColumns, CategorySelect, loadBusinessOptions, type BusinessCardRow, type CategoryOption, type Option,
} from "@/components/business/shared";
import { ListingSources } from "@/components/business/unclaimed";
import { fieldLabel, localName } from "@/components/marketplace/shared";
import {
  directoryFiltersFromParams, directoryFiltersToParams, ilikeTerm, type DirectoryFilters,
} from "@/lib/business/model";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { byName } from "@/lib/sort";
import { getSupabase } from "@/lib/supabase/client";

const PAGE_SIZE = 24;

export function BusinessDirectory({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const filters = useMemo(() => directoryFiltersFromParams(new URLSearchParams(params.toString())), [params]);
  const [draft, setDraft] = useState<DirectoryFilters>(filters);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [localities, setLocalities] = useState<Option[]>([]);
  const [optionsLoaded, setOptionsLoaded] = useState(false);
  const [rows, setRows] = useState<BusinessCardRow[] | null>(null);
  const [count, setCount] = useState(0);
  const [error, setError] = useState(false);
  const d = t.business.directory;

  useEffect(() => setDraft(filters), [filters]);

  useEffect(() => {
    if (!supabase) return;
    void loadBusinessOptions(supabase).then((o) => {
      setCategories(o.categories);
      setLocalities(o.localities);
      setOptionsLoaded(true);
    });
  }, [supabase]);

  const category = categories.find((c) => c.slug === filters.category);
  const locality = localities.find((l) => l.slug === filters.locality);

  useEffect(() => {
    if (!supabase || !optionsLoaded) return;
    let active = true;
    setRows(null);
    let q = supabase
      .from("organisations")
      .select(businessCardColumns, { count: "exact" })
      .eq("directory_status", "published")
      .is("deleted_at", null);
    const term = ilikeTerm(filters.q);
    if (term) q = q.or(`name.ilike.*${term}*,summary.ilike.*${term}*`);
    if (category) q = q.eq("category_id", category.id);
    if (locality) q = q.or(`locality_id.eq.${locality.id},serves_whole_island.eq.true,service_locality_ids.cs.{${locality.id}}`);
    if (filters.base === "island") q = q.eq("is_mainland", false);
    if (filters.base === "mainland") q = q.eq("is_mainland", true);
    const from = (filters.page - 1) * PAGE_SIZE;
    q.order("unclaimed").order("name").order("id").range(from, from + PAGE_SIZE - 1).then(({ data, count: total, error: err }) => {
      if (!active) return;
      setError(Boolean(err));
      setRows(err ? [] : ((data ?? []) as unknown as BusinessCardRow[]));
      setCount(total ?? 0);
    });
    return () => {
      active = false;
    };
  }, [supabase, filters, category, locality, optionsLoaded]);

  function go(next: Partial<DirectoryFilters>) {
    const qs = directoryFiltersToParams({ ...filters, ...next }).toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  if (!supabase) return <Notice tone="info">{d.unavailable}</Notice>;

  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const filtered = Boolean(filters.q || filters.category || filters.locality || filters.base);
  const draftCategoryId = categories.find((c) => c.slug === draft.category)?.id ?? "";

  return (
    <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
      <div className="space-y-6">
        <form
          className="h-fit space-y-4 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200"
          aria-label={d.filtersTitle}
          onSubmit={(e) => {
            e.preventDefault();
            go({ ...draft, page: 1 });
          }}
        >
          <label className={fieldLabel}>
            {d.search}
            <input type="search" value={draft.q} maxLength={100} placeholder={d.searchPlaceholder}
              onChange={(e) => setDraft({ ...draft, q: e.target.value })} className={inputClass} />
          </label>
          <label className={fieldLabel}>
            {d.category}
            <CategorySelect t={t} locale={locale} categories={categories} value={draftCategoryId} emptyLabel={d.any}
              onChange={(id) => setDraft({ ...draft, category: categories.find((c) => c.id === id)?.slug ?? "" })} />
          </label>
          <label className={fieldLabel}>
            {d.locality}
            <select value={draft.locality} onChange={(e) => setDraft({ ...draft, locality: e.target.value })} className={inputClass}>
              <option value="">{d.any}</option>
              {byName(localities, locale).map((l) => <option key={l.id} value={l.slug}>{localName(l, locale)}</option>)}
            </select>
          </label>
          <label className={fieldLabel}>
            {d.base}
            <select value={draft.base} onChange={(e) => setDraft({ ...draft, base: e.target.value as DirectoryFilters["base"] })} className={inputClass}>
              <option value="">{d.baseAny}</option>
              <option value="island">{d.baseIsland}</option>
              <option value="mainland">{d.baseMainland}</option>
            </select>
          </label>
          <div className="flex gap-2">
            <button type="submit" className={buttonPrimary}>{d.apply}</button>
            <button type="button" className={buttonSecondary} onClick={() => router.replace(pathname, { scroll: false })}>{d.clear}</button>
          </div>
        </form>
        <AdSlot placement="directory_card" t={t} categoryId={category?.id} localityId={locality?.id} />
      </div>

      <section aria-live="polite" aria-busy={rows === null}>
        {category && <AdSlot placement="category" t={t} categoryId={category.id} localityId={locality?.id} className="pb-5" />}
        {error && <Notice tone="error">{d.loadError}</Notice>}
        {rows === null ? (
          <p className="text-slate-600">{t.admin.common.loading}</p>
        ) : rows.length === 0 ? (
          !error && <p className="rounded-xl bg-white p-6 text-slate-700 shadow-sm">{filtered ? d.noResults : d.noneYet}</p>
        ) : (
          <>
            <p className="mb-3 text-sm text-slate-600">{count === 1 ? d.oneResult : format(d.results, { count })}</p>
            {rows.some((r) => r.unclaimed) && (
              <p className="mb-3 border-l-4 border-teal-600 pl-2 text-sm text-slate-700" data-listing-key>{t.listings.directoryNote}</p>
            )}
            <ul className="grid gap-4 sm:grid-cols-2">
              {rows.map((r) => <BusinessCard key={r.id} row={r} t={t} locale={locale} supabase={supabase} />)}
            </ul>
            {pages > 1 && (
              <nav className="mt-6 flex items-center justify-center gap-3" aria-label="Pagination">
                <button type="button" className={buttonSecondary} disabled={filters.page <= 1} onClick={() => go({ page: filters.page - 1 })}>
                  {t.admin.common.previous}
                </button>
                <span className="text-sm">{filters.page} / {pages}</span>
                <button type="button" className={buttonSecondary} disabled={filters.page >= pages} onClick={() => go({ page: filters.page + 1 })}>
                  {t.admin.common.next}
                </button>
              </nav>
            )}
          </>
        )}
        <p className="mt-6 text-xs text-slate-500">{d.orderNote}</p>
        {rows?.some((r) => r.unclaimed) && <p className="mt-1 text-xs text-slate-500" data-listing-sources><ListingSources t={t} /></p>}
      </section>
    </div>
  );
}
