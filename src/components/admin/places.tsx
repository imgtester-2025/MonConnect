"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { AdminTools } from "@/components/admin/admin-tools";
import { AdminBookings, BookingsAttention } from "@/components/admin/bookings";
import { AdminExplore } from "@/components/admin/explore";
import { buttonPrimary, buttonSecondary, card, formatDate, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { format, type Locale } from "@/lib/i18n";
import type { PlaceKind, PlaceType } from "@/lib/places";
import { href } from "@/lib/routes";
import { byLabel } from "@/lib/sort";

type Source = "datamap_wales" | "fsa" | "openstreetmap" | "mon_connect";
const sourceOrder: Source[] = ["datamap_wales", "fsa", "mon_connect", "openstreetmap"];

interface Summary {
  eat_drink: number;
  visit: number;
  sport: number;
  hidden: number;
  fsa: number;
  datamap_wales: number;
  openstreetmap: number;
  mon_connect: number;
  last_import: string | null;
}
interface ImportResult {
  source: Source;
  error?: string;
  found?: number;
  added?: number;
  updated?: number;
  merged?: number;
  skipped?: number;
  retired?: number;
}
interface Row {
  id: string;
  kind: PlaceKind;
  type: PlaceType;
  name: string;
  name_cy: string | null;
  summary_en: string | null;
  summary_cy: string | null;
  hidden: boolean;
  hidden_reason: string | null;
  locked: boolean;
  verified_at: string | null;
  active: boolean;
  fsa_ref: string | null;
  datamap_ref: string | null;
  osm_ref: string | null;
  listed_ref: string | null;
}

const pageSize = 25;

/** Administrator tools for Eat & Drink, Places to Visit and Sport & Leisure. */
export function AdminPlaces() {
  const { t } = useAdmin();
  const [tick, setTick] = useState(0);
  return (
    <AdminTools section="places" panels={{
      list: <PlaceList tick={tick} />,
      explore: <AdminExplore />,
      bookings: <><BookingsAttention /><AdminBookings /></>,
      import: (
        <>
          <p className="max-w-prose text-sm text-slate-600">{t.admin.places.intro}</p>
          <SummaryAndImport tick={tick} onImported={() => setTick((n) => n + 1)} />
        </>
      ),
    }} />
  );
}

function SummaryAndImport({ tick, onImported }: { tick: number; onImported: () => void }) {
  const { supabase, t, locale } = useAdmin();
  const a = t.admin.places;
  const feedback = useFeedback(t);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [busy, setBusy] = useState<Source | "all" | null>(null);
  const [lines, setLines] = useState<string[]>([]);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_places_summary");
    if (error) return feedback.fail(error);
    setSummary(data as Summary);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => {
    void load();
  }, [load, tick]);

  async function run(source: Source | null) {
    setBusy(source ?? "all");
    feedback.clear();
    setLines([]);
    const { data, error } = await supabase.functions.invoke("import-places", { body: source ? { sources: [source] } : {} });
    setBusy(null);
    if (error) {
      const status = (error as { context?: { status?: number } }).context?.status;
      return status === undefined || status === 404 ? feedback.ok(a.importUnavailable) : feedback.fail(error);
    }
    setLines(((data as { results: ImportResult[] }).results ?? []).map((r) => {
      const name = a.sources[r.source] ?? r.source;
      if (r.error) return format(a.importFailed, { source: name, error: r.error });
      return format(a.importResult, {
        source: name, found: r.found ?? 0, added: r.added ?? 0, updated: r.updated ?? 0, merged: r.merged ?? 0, skipped: r.skipped ?? 0, retired: r.retired ?? 0,
      });
    }));
    onImported();
  }

  return (
    <section className={card} aria-labelledby="places-summary-heading">
      <h2 id="places-summary-heading" className="text-lg font-bold text-sea-900">{a.summaryTitle}</h2>
      {summary && (
        <div className="mt-2 text-sm text-slate-700" data-places-summary>
          <p>
            <strong>{a.eat}</strong> {summary.eat_drink} · <strong>{a.visit}</strong> {summary.visit} · <strong>{a.sport}</strong> {summary.sport} · <strong>{a.hidden}</strong> {summary.hidden}
          </p>
          <p>{sourceOrder.map((s) => `${format(a.fromSource, { source: a.sources[s] })}: ${summary[s]}`).join(" · ")}</p>
          <p>{summary.last_import ? format(a.lastImport, { date: formatDate(summary.last_import, locale) }) : a.noImport}</p>
        </div>
      )}
      <h3 className="mt-4 font-semibold text-sea-900">{a.importTitle}</h3>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={buttonPrimary} disabled={busy !== null} onClick={() => run(null)}>
          {busy === "all" ? a.importing : a.importAll}
        </button>
        {sourceOrder.map((s) => (
          <button key={s} type="button" className={buttonSecondary} disabled={busy !== null} onClick={() => run(s)}>
            {busy === s ? a.importing : `${a.importOne}: ${a.sources[s]}`}
          </button>
        ))}
      </div>
      {feedback.node}
      {lines.length > 0 && <ul className="mt-3 list-disc space-y-1 pl-5 text-sm" data-import-results>{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
    </section>
  );
}

function PlaceList({ tick }: { tick: number }) {
  const { supabase, t, locale } = useAdmin();
  const a = t.admin.places;
  const feedback = useFeedback(t);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<PlaceKind | "">("");
  const [show, setShow] = useState<"all" | "hidden" | "inactive">("all");
  const [limit, setLimit] = useState(pageSize);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [more, setMore] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const timer = setTimeout(async () => {
      let q = supabase.from("places")
        .select("id, kind, type, name, name_cy, summary_en, summary_cy, hidden, hidden_reason, locked, verified_at, active, fsa_ref, datamap_ref, osm_ref, listed_ref")
        .order("name").limit(limit + 1);
      const term = query.trim().replace(/[%_,()]/g, " ");
      if (term) q = q.ilike("name", `%${term}%`);
      if (kind) q = q.eq("kind", kind);
      if (show === "hidden") q = q.eq("hidden", true);
      if (show === "inactive") q = q.eq("active", false);
      const { data, error } = await q;
      if (error) return feedback.fail(error);
      setRows((data as Row[]).slice(0, limit));
      setMore((data as Row[]).length > limit);
    }, 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, query, kind, show, limit, tick, version]);

  return (
    <section className={card} aria-labelledby="places-list-heading">
      <h2 id="places-list-heading" className="text-lg font-bold text-sea-900">{a.listTitle}</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <label className="block text-sm font-medium">{a.search}
          <input className={inputClass} type="search" value={query} onChange={(e) => { setQuery(e.target.value); setLimit(pageSize); }} />
        </label>
        <label className="block text-sm font-medium">{a.kind}
          <select className={inputClass} value={kind} onChange={(e) => { setKind(e.target.value as PlaceKind | ""); setLimit(pageSize); }}>
            <option value="">{a.allKinds}</option>
            {byLabel([["eat_drink", a.eat], ["visit", a.visit], ["sport", a.sport]] as const, ([, l]) => l, locale).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className="block text-sm font-medium">{a.show}
          <select className={inputClass} value={show} onChange={(e) => { setShow(e.target.value as typeof show); setLimit(pageSize); }}>
            <option value="all">{a.showAll}</option>
            <option value="hidden">{a.showHidden}</option>
            <option value="inactive">{a.showInactive}</option>
          </select>
        </label>
      </div>
      {feedback.node}
      {rows && rows.length === 0 && <p className="mt-3 text-slate-600">{a.none}</p>}
      <ul className="mt-3 divide-y divide-slate-100">
        {rows?.map((r) => <PlaceRow key={r.id} row={r} onChanged={() => setVersion((n) => n + 1)} />)}
      </ul>
      {more && <button type="button" className={`${buttonSecondary} mt-3`} onClick={() => setLimit((n) => n + pageSize)}>{a.more}</button>}
    </section>
  );
}

function PlaceRow({ row, onChanged }: { row: Row; onChanged: () => void }) {
  const { supabase, t, locale } = useAdmin();
  const a = t.admin.places;
  const feedback = useFeedback(t);
  const [editing, setEditing] = useState(false);
  const [hiding, setHiding] = useState(false);
  const [reason, setReason] = useState("");
  const [f, setF] = useState({ name: row.name, name_cy: row.name_cy ?? "", summary_en: row.summary_en ?? "", summary_cy: row.summary_cy ?? "" });
  const set = <K extends keyof typeof f>(k: K, v: string) => setF((p) => ({ ...p, [k]: v }));

  async function update(patch: Partial<Row>, message: string) {
    feedback.clear();
    const { error } = await supabase.from("places").update(patch).eq("id", row.id);
    if (error) return feedback.fail(error);
    feedback.ok(message);
    setEditing(false);
    setHiding(false);
    setReason("");
    onChanged();
  }
  const n = (v: string) => v.trim() || null;
  const sources = [row.datamap_ref && a.sources.datamap_wales, row.fsa_ref && a.sources.fsa, row.osm_ref && a.sources.openstreetmap, row.listed_ref && a.sources.mon_connect].filter(Boolean).join(", ");

  return (
    <li className="py-3" data-place={row.name}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold">
          {row.name}
          {row.name_cy && <span lang="cy" className="font-normal text-slate-600"> · {row.name_cy}</span>}
          <span className="text-sm font-normal text-slate-600"> · {t.places.type[row.type]}</span>
        </p>
        <div className="flex flex-wrap gap-1 text-xs font-semibold">
          {row.hidden && <span className="rounded bg-alert-100 px-1.5 py-0.5 text-alert-700">{a.hidden}</span>}
          {!row.active && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">{a.inactive}</span>}
          {row.locked && <span className="rounded bg-sea-50 px-1.5 py-0.5 text-sea-900">{a.locked}</span>}
          {row.verified_at && <span className="rounded bg-teal-100 px-1.5 py-0.5 text-teal-800">{format(a.verified, { date: formatDate(row.verified_at, locale) })}</span>}
        </div>
      </div>
      <p className="text-xs text-slate-500">{sources}</p>
      {row.hidden && row.hidden_reason && <p className="text-sm text-alert-700">{format(a.hiddenBecause, { reason: row.hidden_reason })}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {row.active && !row.hidden && (
          <Link className="text-sm font-semibold text-teal-700 underline" href={`${href(locale as Locale, "place")}?id=${row.id}`}>{a.view}</Link>
        )}
        <button type="button" className={buttonSecondary} onClick={() => setEditing((v) => !v)}>{a.edit}</button>
        <button type="button" className={buttonSecondary} onClick={() => update({ verified_at: new Date().toISOString() }, a.saved)}>{a.markVerified}</button>
        {row.locked && <button type="button" className={buttonSecondary} onClick={() => update({ locked: false }, a.saved)}>{a.unlock}</button>}
        {row.hidden
          ? <button type="button" className={buttonSecondary} onClick={() => update({ hidden: false, hidden_reason: null }, a.saved)}>{a.unhide}</button>
          : <button type="button" className="text-sm font-semibold text-alert-700 underline" onClick={() => setHiding((v) => !v)}>{a.hide}</button>}
      </div>
      {hiding && (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label className="block grow text-sm font-medium">{a.hideReason}
            <input className={inputClass} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <button type="button" className={buttonPrimary} disabled={reason.trim().length < 5} onClick={() => update({ hidden: true, hidden_reason: reason.trim() }, a.saved)}>{a.hide}</button>
        </div>
      )}
      {editing && (
        <div className="mt-3 grid gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-2">
          <label className="block text-sm font-medium">{a.nameEn}<input className={inputClass} maxLength={120} value={f.name} onChange={(e) => set("name", e.target.value)} /></label>
          <label className="block text-sm font-medium">{a.nameCy}<input className={inputClass} lang="cy" maxLength={120} value={f.name_cy} onChange={(e) => set("name_cy", e.target.value)} /></label>
          <label className="block text-sm font-medium">{a.summaryEn}<textarea className={inputClass} rows={2} maxLength={600} value={f.summary_en} onChange={(e) => set("summary_en", e.target.value)} /></label>
          <label className="block text-sm font-medium">{a.summaryCy}<textarea className={inputClass} lang="cy" rows={2} maxLength={600} value={f.summary_cy} onChange={(e) => set("summary_cy", e.target.value)} /></label>
          <p className="text-xs text-slate-600 sm:col-span-2">{a.lockHint}</p>
          <div className="sm:col-span-2">
            <button type="button" className={buttonPrimary} disabled={f.name.trim().length < 2}
              onClick={() => update({ name: f.name.trim(), name_cy: n(f.name_cy), summary_en: n(f.summary_en), summary_cy: n(f.summary_cy), locked: true }, a.saved)}>
              {a.save}
            </button>
          </div>
        </div>
      )}
      {feedback.node}
    </li>
  );
}
