"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import { buttonPrimary, buttonSecondary } from "@/components/admin/ui";
import { AdSlot } from "@/components/business/ad-slot";
import {
  cardColumns, countLabel, fieldLabel, ListingCard, localName, useMemberId, type CardListing, type Named,
} from "@/components/marketplace/shared";
import type { Dictionary, Locale } from "@/lib/i18n";
import {
  conditions, filtersFromParams, filtersToParams, savedQuery, type BrowseFilters, type ListingKind,
} from "@/lib/marketplace/model";
import { href } from "@/lib/routes";
import { byName } from "@/lib/sort";
import { getSupabase } from "@/lib/supabase/client";

const PAGE_SIZE = 24;

interface Option extends Named {
  id: string;
  slug: string;
}

export function MarketplaceBrowse({ kind, locale, t }: { kind: ListingKind; locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const filters = useMemo(() => filtersFromParams(new URLSearchParams(params.toString())), [params]);
  const [draft, setDraft] = useState<BrowseFilters>(filters);
  const [categories, setCategories] = useState<Option[]>([]);
  const [localities, setLocalities] = useState<Option[]>([]);
  const [optionsLoaded, setOptionsLoaded] = useState(false);
  const [rows, setRows] = useState<CardListing[] | null>(null);
  const [count, setCount] = useState(0);
  const [error, setError] = useState(false);
  const uid = useMemberId(supabase);
  const m = t.market;

  useEffect(() => setDraft(filters), [filters]);

  useEffect(() => {
    if (!supabase) return;
    void Promise.all([
      supabase.from("categories").select("id, slug, name_en, name_cy").eq("module", kind).eq("prohibited", false).order("sort_order"),
      supabase.from("locations").select("id, slug, name_en, name_cy").in("kind", ["town", "village"]).eq("on_anglesey", true).order("name_en"),
    ]).then(([c, l]) => {
      setCategories((c.data ?? []) as Option[]);
      setLocalities((l.data ?? []) as Option[]);
      setOptionsLoaded(true);
    });
  }, [supabase, kind]);

  useEffect(() => {
    if (!supabase || !optionsLoaded) return;
    let active = true;
    setRows(null);
    let q = supabase
      .from("marketplace_listings")
      .select(cardColumns, { count: "exact" })
      .eq("kind", kind)
      .in("status", ["published", "reserved"])
      .gt("expires_at", new Date().toISOString());
    if (filters.q) q = q.textSearch("search_text", filters.q, { type: "websearch", config: "simple" });
    const category = categories.find((c) => c.slug === filters.category);
    if (category) q = q.eq("category_id", category.id);
    const locality = localities.find((l) => l.slug === filters.locality);
    if (locality) q = q.eq("locality_id", locality.id);
    if (filters.condition) q = q.eq("condition", filters.condition);
    if (kind === "for_sale" && filters.min) q = q.gte("price_pence", Number(filters.min) * 100);
    if (kind === "for_sale" && filters.max) q = q.lte("price_pence", Number(filters.max) * 100);
    if (kind === "for_sale" && filters.sort !== "newest") {
      q = q.order("price_pence", { ascending: filters.sort === "price_asc" });
    } else {
      q = q.order("published_at", { ascending: false });
    }
    const from = (filters.page - 1) * PAGE_SIZE;
    q.range(from, from + PAGE_SIZE - 1).then(({ data, count: total, error: err }) => {
      if (!active) return;
      if (err) {
        setError(true);
        setRows([]);
        return;
      }
      setError(false);
      setRows((data ?? []) as unknown as CardListing[]);
      setCount(total ?? 0);
    });
    return () => {
      active = false;
    };
  }, [supabase, kind, filters, categories, localities, optionsLoaded]);

  function go(next: Partial<BrowseFilters>) {
    const qs = filtersToParams({ ...filters, ...next }).toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  if (!supabase) return <Notice tone="info">{m.unavailable}</Notice>;

  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const filtered = Boolean(filters.q || filters.category || filters.locality || filters.condition || filters.min || filters.max);

  return (
    <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
      <div className="space-y-6">
        <form
          className="h-fit space-y-4 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200"
          aria-label={m.filters.title}
          onSubmit={(e) => {
            e.preventDefault();
            go({ ...draft, page: 1 });
          }}
        >
          <label className={fieldLabel}>
            {m.filters.search}
            <input type="search" value={draft.q} maxLength={100} placeholder={m.filters.searchPlaceholder}
              onChange={(e) => setDraft({ ...draft, q: e.target.value })} className={inputClass} />
          </label>
          <label className={fieldLabel}>
            {m.filters.category}
            <select value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} className={inputClass}>
              <option value="">{m.filters.any}</option>
              {byName(categories, locale).map((c) => <option key={c.id} value={c.slug}>{localName(c, locale)}</option>)}
            </select>
          </label>
          <label className={fieldLabel}>
            {m.filters.locality}
            <select value={draft.locality} onChange={(e) => setDraft({ ...draft, locality: e.target.value })} className={inputClass}>
              <option value="">{m.filters.any}</option>
              {byName(localities, locale).map((l) => <option key={l.id} value={l.slug}>{localName(l, locale)}</option>)}
            </select>
          </label>
          <label className={fieldLabel}>
            {m.filters.condition}
            <select value={draft.condition} onChange={(e) => setDraft({ ...draft, condition: e.target.value })} className={inputClass}>
              <option value="">{m.filters.any}</option>
              {conditions.map((c) => <option key={c} value={c}>{m.conditions[c]}</option>)}
            </select>
          </label>
          {kind === "for_sale" && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <label className={fieldLabel}>
                  {m.filters.minPrice}
                  <input inputMode="numeric" pattern="[0-9]*" value={draft.min}
                    onChange={(e) => setDraft({ ...draft, min: e.target.value.replace(/\D/g, "").slice(0, 7) })} className={inputClass} />
                </label>
                <label className={fieldLabel}>
                  {m.filters.maxPrice}
                  <input inputMode="numeric" pattern="[0-9]*" value={draft.max}
                    onChange={(e) => setDraft({ ...draft, max: e.target.value.replace(/\D/g, "").slice(0, 7) })} className={inputClass} />
                </label>
              </div>
              <label className={fieldLabel}>
                {m.filters.sort}
                <select value={draft.sort} onChange={(e) => setDraft({ ...draft, sort: e.target.value as BrowseFilters["sort"] })} className={inputClass}>
                  <option value="newest">{m.filters.newest}</option>
                  <option value="price_asc">{m.filters.priceAsc}</option>
                  <option value="price_desc">{m.filters.priceDesc}</option>
                </select>
              </label>
            </>
          )}
          <div className="flex gap-2">
            <button type="submit" className={buttonPrimary}>{m.filters.apply}</button>
            <button type="button" className={buttonSecondary} onClick={() => router.replace(pathname, { scroll: false })}>{m.filters.clear}</button>
          </div>
          {uid && <SaveSearch kind={kind} filters={filters} t={t} />}
        </form>
        <AdSlot placement="marketplace" t={t} categoryId={categories.find((c) => c.slug === filters.category)?.id} />
      </div>

      <section aria-live="polite" aria-busy={rows === null}>
        {error && <Notice tone="error">{m.loadError}</Notice>}
        {rows === null ? (
          <p className="text-slate-600">{t.admin.common.loading}</p>
        ) : rows.length === 0 ? (
          !error && <p className="rounded-xl bg-white p-6 text-slate-700 shadow-sm">{filtered ? m.noResults : m.noListingsYet}</p>
        ) : (
          <>
            <p className="mb-3 text-sm text-slate-600">{countLabel(t, count)}</p>
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {rows.map((r) => <ListingCard key={r.id} listing={r} t={t} locale={locale} supabase={supabase} />)}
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
        <p className="mt-6 text-sm">
          <Link href={href(locale, "marketplace-safety")} className="font-semibold text-teal-700 underline">{m.safetyLink}</Link>
        </p>
      </section>
    </div>
  );
}

function SaveSearch({ kind, filters, t }: { kind: ListingKind; filters: BrowseFilters; t: Dictionary }) {
  const supabase = getSupabase()!;
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const m = t.market.filters;
  if (!open) {
    return (
      <button type="button" className="text-sm font-semibold text-teal-700 underline" onClick={() => setOpen(true)}>{m.saveSearch}</button>
    );
  }
  return (
    <div className="space-y-2 border-t border-slate-200 pt-3">
      <label className={fieldLabel}>
        {m.saveSearchName}
        <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className={inputClass} />
      </label>
      <button
        type="button"
        className={buttonSecondary}
        disabled={!name.trim()}
        onClick={async () => {
          const { error } = await supabase.from("saved_searches").insert({ kind, name: name.trim(), query: savedQuery(filters) });
          setStatus(error ? { ok: false, text: error.message } : { ok: true, text: m.searchSaved });
          if (!error) setName("");
        }}
      >
        {t.admin.common.save}
      </button>
      {status && <p role={status.ok ? "status" : "alert"} className={`text-sm ${status.ok ? "text-teal-700" : "text-alert-700"}`}>{status.text}</p>}
    </div>
  );
}
