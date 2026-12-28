"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { AdminTools } from "@/components/admin/admin-tools";
import { AdminListings } from "@/components/admin/listings";
import { buttonPrimary, buttonSecondary, card, formatDate, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { localName, type Named } from "@/components/marketplace/shared";
import { asLayout, previewLink } from "@/lib/business/layouts";
import { businessHref } from "@/components/business/shared";
import { ilikeTerm } from "@/lib/business/model";
import { format, type Locale } from "@/lib/i18n";
import { basePath } from "@/lib/routes";
import { byName } from "@/lib/sort";

const statuses = ["new", "contacted", "page_created", "claimed", "not_interested", "do_not_contact"] as const;
type ProspectStatus = (typeof statuses)[number];
/** Statuses an administrator sets by hand; the others follow the sample page and claim. */
const settable: ProspectStatus[] = ["new", "contacted", "not_interested", "do_not_contact"];
const PAGE_SIZE = 25;

interface Category extends Named {
  id: string;
  page_layout: string;
}
interface Locality extends Named {
  id: string;
}
interface ProspectRow {
  id: string;
  name: string;
  category_id: string | null;
  address_text: string | null;
  postcode: string | null;
  telephone: string | null;
  website: string | null;
  email: string | null;
  source: "openstreetmap" | "fsa" | "manual";
  status: ProspectStatus;
  contact_notes: string | null;
  last_contacted_at: string | null;
  organisation_id: string | null;
  listing: string;
  locality: Named | null;
  organisation: { slug: string; preview_expires_at: string | null; directory_status: string } | null;
}
interface Summary {
  total: number;
  by_status: Partial<Record<ProspectStatus, number>>;
  last_import: string | null;
}
interface Filters {
  q: string;
  category: string;
  locality: string;
  status: string;
}

/** Administrator-only outreach list. Every RPC re-checks administrator access with two-factor sign-in. */
export function AdminProspects() {
  const { supabase, t, locale } = useAdmin();
  const p = t.admin.prospects;
  const feedback = useFeedback(t);
  const [categories, setCategories] = useState<Category[]>([]);
  const [localities, setLocalities] = useState<Locality[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [filters, setFilters] = useState<Filters>({ q: "", category: "", locality: "", status: "" });
  const [applied, setApplied] = useState<Filters>(filters);
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<ProspectRow[] | null>(null);
  const [count, setCount] = useState(0);

  useEffect(() => {
    void (async () => {
      const [cats, locs] = await Promise.all([
        supabase.from("categories").select("id, name_en, name_cy, page_layout").eq("module", "businesses").eq("active", true).order("sort_order"),
        supabase.from("locations").select("id, name_en, name_cy").eq("on_anglesey", true).in("kind", ["town", "village"]).eq("active", true).order("name_en"),
      ]);
      setCategories((cats.data ?? []) as Category[]);
      setLocalities((locs.data ?? []) as Locality[]);
    })();
  }, [supabase]);

  const loadSummary = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_prospect_summary");
    if (error) feedback.fail(error);
    setSummary((data ?? null) as Summary | null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);

  const load = useCallback(async () => {
    let query = supabase.from("business_prospects")
      .select("id, name, category_id, address_text, postcode, telephone, website, email, source, status, contact_notes, last_contacted_at, organisation_id, listing, " +
              "locality:locations(name_en, name_cy), organisation:organisations(slug, preview_expires_at, directory_status)", { count: "exact" })
      .order("name").range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
    if (applied.q.trim()) query = query.ilike("name", `%${ilikeTerm(applied.q)}%`);
    if (applied.category === "none") query = query.is("category_id", null);
    else if (applied.category) query = query.eq("category_id", applied.category);
    if (applied.locality) query = query.eq("locality_id", applied.locality);
    if (applied.status) query = query.eq("status", applied.status);
    const { data, error, count: total } = await query;
    if (error) feedback.fail(error);
    setRows((data ?? []) as unknown as ProspectRow[]);
    setCount(total ?? 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, applied, page]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <AdminTools section="prospects" panels={{
      directory: <AdminListings categories={categories} onChanged={() => void Promise.all([load(), loadSummary()])} />,
      prospects: (
        <>
          <section className={card}>
            <p className="text-slate-700">{p.intro}</p>
            <p className="mt-2 text-sm text-slate-600">{p.licence}</p>
            <p className="mt-2 rounded-md bg-sand-100 p-3 text-sm text-slate-800">{p.contactRules}</p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              {summary && (
                <p className="text-sm text-slate-700">
                  <strong>{format(p.total, { count: summary.total })}</strong>
                  {" · "}{summary.last_import ? format(p.lastImport, { date: formatDate(summary.last_import, locale) }) : p.neverImported}
                  {statuses.filter((s) => summary.by_status[s]).map((s) => <span key={s}> · {p.status[s]}: {summary.by_status[s]}</span>)}
                </p>
              )}
            </div>
            {feedback.node}
          </section>
          <section className={card}>
            <form
              className="grid gap-3 sm:grid-cols-5"
              onSubmit={(e) => {
                e.preventDefault();
                setPage(0);
                setApplied(filters);
              }}
            >
              <label className="text-sm font-medium sm:col-span-2">
                {p.search}
                <input value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} className={inputClass} maxLength={80} />
              </label>
              <label className="text-sm font-medium">
                {p.category}
                <select value={filters.category} onChange={(e) => setFilters({ ...filters, category: e.target.value })} className={inputClass}>
                  <option value="">{p.anyCategory}</option>
                  <option value="none">{p.noCategory}</option>
                  {byName(categories, locale).map((c) => <option key={c.id} value={c.id}>{localName(c, locale)}</option>)}
                </select>
              </label>
              <label className="text-sm font-medium">
                {p.locality}
                <select value={filters.locality} onChange={(e) => setFilters({ ...filters, locality: e.target.value })} className={inputClass}>
                  <option value="">{p.anyLocality}</option>
                  {byName(localities, locale).map((l) => <option key={l.id} value={l.id}>{localName(l, locale)}</option>)}
                </select>
              </label>
              <label className="text-sm font-medium">
                {p.statusLabel}
                <select value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })} className={inputClass}>
                  <option value="">{p.anyStatus}</option>
                  {statuses.map((s) => <option key={s} value={s}>{p.status[s]}</option>)}
                </select>
              </label>
              <div className="sm:col-span-5"><button type="submit" className={buttonSecondary}>{p.filter}</button></div>
            </form>

            {rows === null ? <p className="mt-4 text-slate-600">{t.admin.common.loading}</p> : rows.length === 0 ? (
              <p className="mt-4 text-slate-600">{p.none}</p>
            ) : (
              <>
                <p className="mt-4 text-sm text-slate-600">
                  {format(p.showing, { from: page * PAGE_SIZE + 1, to: page * PAGE_SIZE + rows.length, count })}
                </p>
                <ul className="mt-2 divide-y divide-slate-200">
                  {rows.map((r) => (
                    <ProspectItem key={r.id} row={r} categories={categories} onChanged={async () => { await Promise.all([load(), loadSummary()]); }} />
                  ))}
                </ul>
                <div className="mt-3 flex gap-2">
                  <button type="button" className={buttonSecondary} disabled={page === 0} onClick={() => setPage(page - 1)}>{p.previous}</button>
                  <button type="button" className={buttonSecondary} disabled={(page + 1) * PAGE_SIZE >= count} onClick={() => setPage(page + 1)}>{p.next}</button>
                </div>
              </>
            )}
          </section>
        </>
      ),
      add: <AddProspect categories={categories} localities={localities} onAdded={async () => { await Promise.all([load(), loadSummary()]); }} />,
    }} />
  );
}

function AddProspect({ categories, localities, onAdded }: { categories: Category[]; localities: Locality[]; onAdded: () => Promise<void> }) {
  const { supabase, t, locale } = useAdmin();
  const p = t.admin.prospects;
  const feedback = useFeedback(t);
  const empty = { name: "", category: "", locality: "", telephone: "", website: "", email: "" };
  const [form, setForm] = useState(empty);
  const field = (key: keyof typeof empty) => ({
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [key]: e.target.value }),
  });
  return (
    <details className={card}>
      <summary className="cursor-pointer text-lg font-bold text-sea-900">{p.addTitle}</summary>
      <form
        className="mt-3 grid gap-3 sm:grid-cols-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const { error } = await supabase.rpc("admin_add_prospect", {
            p_name: form.name, p_category: form.category || null, p_locality: form.locality || null,
            p_telephone: form.telephone || null, p_website: form.website || null, p_email: form.email || null,
          });
          if (error) return feedback.fail(error);
          feedback.ok(p.added);
          setForm(empty);
          await onAdded();
        }}
      >
        <label className="text-sm font-medium">{p.name}<input {...field("name")} maxLength={120} className={inputClass} required /></label>
        <label className="text-sm font-medium">
          {p.category}
          <select {...field("category")} className={inputClass}>
            <option value="">{p.chooseCategory}</option>
            {byName(categories, locale).map((c) => <option key={c.id} value={c.id}>{localName(c, locale)}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium">
          {p.locality}
          <select {...field("locality")} className={inputClass}>
            <option value="">{p.anyLocality}</option>
            {byName(localities, locale).map((l) => <option key={l.id} value={l.id}>{localName(l, locale)}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium">{p.telephone}<input {...field("telephone")} maxLength={40} inputMode="tel" className={inputClass} /></label>
        <label className="text-sm font-medium">{p.website}<input {...field("website")} maxLength={300} type="url" placeholder="https://" className={inputClass} /></label>
        <label className="text-sm font-medium">{p.email}<input {...field("email")} maxLength={200} type="email" className={inputClass} /></label>
        <div className="sm:col-span-3"><button type="submit" className={buttonPrimary} disabled={form.name.trim().length < 2}>{p.add}</button></div>
      </form>
      {feedback.node}
    </details>
  );
}

function ProspectItem({ row, categories, onChanged }: { row: ProspectRow; categories: Category[]; onChanged: () => Promise<void> }) {
  const { supabase, t, locale } = useAdmin();
  const p = t.admin.prospects;
  const feedback = useFeedback(t);
  const [notes, setNotes] = useState(row.contact_notes ?? "");
  const [link, setLink] = useState<{ url: string; expires: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const category = categories.find((c) => c.id === row.category_id) ?? null;
  const blocked = row.status === "do_not_contact" || row.status === "not_interested";
  const claimed = row.status === "claimed";
  // In the directory as an unclaimed entry, so there is no private sample page.
  const listed = row.listing === "listed" && !claimed;
  const hasPage = !listed && Boolean(row.organisation_id && row.organisation);

  async function update(status: ProspectStatus, extra: { notes?: string; category?: string } = {}) {
    const { error } = await supabase.rpc("admin_update_prospect", {
      p_prospect: row.id, p_status: status, p_notes: extra.notes ?? null, p_category: extra.category ?? null,
    });
    if (error) return feedback.fail(error);
    feedback.ok(p.saved);
    await onChanged();
  }

  async function makePage() {
    setBusy(true);
    const { data, error } = await supabase.rpc("admin_create_prospect_page", { p_prospect: row.id });
    setBusy(false);
    if (error) return feedback.fail(error);
    const made = data as { slug: string; token: string; expires_at: string };
    setLink({ url: previewLink(window.location.origin + basePath, locale, made.slug, made.token), expires: made.expires_at });
    setCopied(false);
    feedback.ok(p.pageCreated);
    await onChanged();
  }

  async function removePage() {
    setBusy(true);
    const { error } = await supabase.rpc("admin_remove_prospect_page", { p_prospect: row.id });
    setBusy(false);
    if (error) return feedback.fail(error);
    setLink(null);
    feedback.ok(p.pageRemoved);
    await onChanged();
  }

  const statusId = `prospect-status-${row.id}`;
  const toggleId = `prospect-page-${row.id}`;
  return (
    <li className="space-y-2 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-sea-900">{row.name}</p>
          <p className="text-sm text-slate-600">
            {category ? localName(category, locale) : p.noCategory}
            {row.locality && <> · {localName(row.locality, locale)}</>}
            {" · "}{p.source[row.source]}
          </p>
          {(row.address_text || row.postcode) && <p className="text-sm text-slate-600">{[row.address_text, row.postcode].filter(Boolean).join(", ")}</p>}
          <p className="flex flex-wrap gap-x-3 text-sm">
            {row.telephone && <a className="text-teal-700 underline" href={`tel:${row.telephone.replace(/[^0-9+]/g, "")}`}>{row.telephone}</a>}
            {row.website && <a className="break-all text-teal-700 underline" href={row.website} target="_blank" rel="noopener noreferrer nofollow">{row.website.replace(/^https?:\/\//, "")}</a>}
            {row.email && <a className="break-all text-teal-700 underline" href={`mailto:${row.email}`}>{row.email}</a>}
          </p>
          {category && <p className="text-xs text-slate-500">{format(p.layout, { layout: p.layouts[asLayout(category.page_layout)] })}</p>}
        </div>
        <div className="flex flex-col items-end gap-2">
          <label htmlFor={statusId} className="sr-only">{p.statusLabel}</label>
          <select
            id={statusId}
            value={settable.includes(row.status) ? row.status : ""}
            disabled={claimed}
            onChange={(e) => void update(e.target.value as ProspectStatus)}
            className="rounded-md border border-slate-300 px-2 py-1 text-sm"
          >
            {!settable.includes(row.status) && <option value="">{p.status[row.status]}</option>}
            {settable.map((s) => <option key={s} value={s}>{p.status[s]}</option>)}
          </select>
          <label htmlFor={toggleId} className="flex cursor-pointer items-center gap-2 text-sm font-medium" title={p.samplePageHint}>
            <input
              id={toggleId}
              type="checkbox"
              role="switch"
              className="peer sr-only"
              checked={hasPage}
              disabled={busy || claimed || listed || (blocked && !hasPage) || (!row.category_id && !hasPage)}
              onChange={(e) => {
                const on = e.target.checked;
                void (on ? makePage() : removePage());
              }}
            />
            <span aria-hidden className="relative h-6 w-11 rounded-full bg-slate-300 transition peer-checked:bg-teal-600 peer-disabled:opacity-50 peer-focus-visible:ring-2 peer-focus-visible:ring-teal-600 after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition peer-checked:after:translate-x-5" />
            {p.samplePage}
          </label>
        </div>
      </div>

      {!row.category_id && !hasPage && (
        <label className="block text-sm">
          <span className="font-medium">{p.category}</span>
          <select defaultValue="" onChange={(e) => e.target.value && void update(row.status, { category: e.target.value })} className={inputClass}>
            <option value="">{p.chooseCategory}</option>
            {byName(categories, locale).map((c) => <option key={c.id} value={c.id}>{localName(c, locale)}</option>)}
          </select>
        </label>
      )}

      {listed && row.organisation && (
        <p className="text-sm text-slate-700">{t.listings.admin.listedNote} <Link className="font-semibold text-teal-700 underline" href={businessHref(locale as Locale, row.organisation.slug)}>{t.listings.admin.openPage}</Link></p>
      )}
      {blocked && <p className="text-sm text-alert-700">{p.blockedNote}</p>}
      {claimed && <p className="text-sm text-teal-700">{p.claimedNote}</p>}

      {link && (
        <div className="rounded-md bg-teal-100 p-3 text-sm">
          <p className="break-all font-mono text-xs" data-testid="preview-link">{link.url}</p>
          <p className="mt-1 text-slate-700">{format(p.linkExpires, { date: formatDate(link.expires, locale) })}</p>
          <div className="mt-2 flex gap-2">
            <button type="button" className={buttonSecondary} onClick={async () => {
              await navigator.clipboard.writeText(link.url);
              setCopied(true);
            }}>{copied ? p.copied : p.copyLink}</button>
            <a className={buttonSecondary} href={link.url} target="_blank" rel="noopener noreferrer">{p.openPage}</a>
          </div>
        </div>
      )}
      {hasPage && !link && !claimed && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
          {row.organisation?.preview_expires_at && format(p.linkExpires, { date: formatDate(row.organisation.preview_expires_at, locale) })}
          <button type="button" className={buttonSecondary} disabled={busy} title={p.newLinkHint} onClick={() => void makePage()}>{p.newLink}</button>
        </p>
      )}

      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void update(row.status, { notes });
        }}
      >
        <label className="min-w-[min(16rem,100%)] flex-1 text-sm">
          <span className="font-medium">{p.notes}</span>
          <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} className={inputClass} />
        </label>
        <button type="submit" className={buttonSecondary} disabled={notes.trim() === (row.contact_notes ?? "").trim()}>{p.saveNotes}</button>
      </form>
      {row.last_contacted_at && <p className="text-xs text-slate-500">{p.status.contacted}: {formatDate(row.last_contacted_at, locale)}</p>}
      {feedback.node}
    </li>
  );
}
