"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { AdminTools } from "@/components/admin/admin-tools";
import { AdminFerries } from "@/components/admin/ferries";
import { buttonPrimary, buttonSecondary, card, formatDate, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { format } from "@/lib/i18n";
import { byLabel } from "@/lib/sort";
import type { RailStation, StopMode } from "@/lib/travel";

interface Summary {
  stops: Partial<Record<StopMode, number>> | null;
  inactive: number;
  last_import: string | null;
}
type Category = "bus" | "rail" | "ferry" | "roads" | "parking" | "ev" | "tides" | "taxi" | "traffic_camera" | "webcam" | "other";
const categories: Category[] = ["bus", "rail", "ferry", "roads", "parking", "ev", "tides", "taxi", "traffic_camera", "webcam", "other"];
interface Link {
  id: string;
  category: Category;
  title_en: string;
  title_cy: string | null;
  description_en: string | null;
  url: string;
  active: boolean;
  sort: number;
}

/** Administrator tools for the travel centre. */
export function AdminTravel() {
  const { t } = useAdmin();
  return (
    <AdminTools section="travel" panels={{
      ferries: <AdminFerries />,
      links: <Links />,
      boards: <Stations />,
      stops: <><p className="max-w-prose text-sm text-slate-600">{t.admin.travel.intro}</p><Stops /></>,
    }} />
  );
}

function Stops() {
  const { supabase, t, locale } = useAdmin();
  const a = t.admin.travel;
  const feedback = useFeedback(t);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_travel_summary");
    if (error) return feedback.fail(error);
    setSummary(data as Summary);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => {
    void load();
  }, [load]);

  async function run() {
    setBusy(true);
    feedback.clear();
    const { data, error } = await supabase.functions.invoke("import-transport", { body: {} });
    setBusy(false);
    if (error) {
      const status = (error as { context?: { status?: number } }).context?.status;
      return status === undefined || status === 404 ? feedback.ok(a.importUnavailable) : feedback.fail(error);
    }
    const r = data as { error?: string; found?: number; added?: number; updated?: number; skipped?: number; retired?: number };
    if (r.error) feedback.ok(format(a.importFailed, { error: r.error }));
    else feedback.ok(format(a.importResult, { found: r.found ?? 0, added: r.added ?? 0, updated: r.updated ?? 0, skipped: r.skipped ?? 0, retired: r.retired ?? 0 }));
    void load();
  }

  return (
    <section className={card} aria-labelledby="stops-summary-heading">
      <h2 id="stops-summary-heading" className="text-lg font-bold text-sea-900">{a.summaryTitle}</h2>
      {summary && (
        <div className="mt-2 text-sm text-slate-700" data-stops-summary>
          <p>{(Object.keys(a.modes) as StopMode[]).filter((m) => summary.stops?.[m]).map((m) => `${a.modes[m]}: ${summary.stops?.[m]}`).join(" · ") || a.noImport}</p>
          {summary.inactive > 0 && <p>{format(a.inactive, { count: summary.inactive })}</p>}
          {summary.last_import && <p>{format(a.lastImport, { date: formatDate(summary.last_import, locale) })}</p>}
        </div>
      )}
      <button type="button" className={`${buttonPrimary} mt-3`} disabled={busy} onClick={run}>{busy ? a.importing : a.import}</button>
      {feedback.node}
    </section>
  );
}

function Stations() {
  const { supabase, t, locale } = useAdmin();
  const a = t.admin.travel;
  const feedback = useFeedback(t);
  const [rows, setRows] = useState<(RailStation & { active: boolean })[]>([]);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from("rail_stations").select("crs, name_en, name_cy, on_island, sort, active").order("sort");
    if (error) return feedback.fail(error);
    setRows(data as (RailStation & { active: boolean })[]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => {
    void load();
  }, [load]);
  async function toggle(crs: string, active: boolean) {
    const { error } = await supabase.from("rail_stations").update({ active }).eq("crs", crs);
    if (error) return feedback.fail(error);
    feedback.ok(a.saved);
    void load();
  }
  return (
    <section className={card} aria-labelledby="stations-heading">
      <h2 id="stations-heading" className="text-lg font-bold text-sea-900">{a.stationsTitle}</h2>
      <p className="mt-1 text-sm text-slate-700">{a.stationsIntro}</p>
      <ul className="mt-3 divide-y divide-slate-100">
        {rows.map((s) => (
          <li key={s.crs} className="flex items-center justify-between gap-2 py-2" data-station={s.crs}>
            <span>{(locale === "cy" && s.name_cy) || s.name_en} <span className="text-sm text-slate-500">({s.crs})</span></span>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="h-4 w-4" checked={s.active} onChange={(e) => toggle(s.crs, e.target.checked)} />
              {s.active ? a.shown : a.hiddenStation}
            </label>
          </li>
        ))}
      </ul>
      {feedback.node}
    </section>
  );
}

function Links() {
  const { supabase, t, locale } = useAdmin();
  const a = t.admin.travel;
  const feedback = useFeedback(t);
  const [rows, setRows] = useState<Link[]>([]);
  const blank = { category: "roads" as Category, title_en: "", title_cy: "", description_en: "", description_cy: "", url: "" };
  const [f, setF] = useState(blank);
  const set = <K extends keyof typeof blank>(k: K, v: (typeof blank)[K]) => setF((p) => ({ ...p, [k]: v }));
  const load = useCallback(async () => {
    const { data, error } = await supabase.from("travel_links").select("id, category, title_en, title_cy, description_en, url, active, sort").order("category").order("sort");
    if (error) return feedback.fail(error);
    setRows(data as Link[]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => {
    void load();
  }, [load]);

  async function add() {
    feedback.clear();
    const n = (v: string) => v.trim() || null;
    const { error } = await supabase.from("travel_links").insert({
      category: f.category, title_en: f.title_en.trim(), title_cy: n(f.title_cy), description_en: n(f.description_en),
      description_cy: n(f.description_cy), url: f.url.trim(), sort: 100,
    });
    if (error) return feedback.fail(error);
    feedback.ok(a.added);
    setF(blank);
    void load();
  }
  async function update(id: string, patch: Partial<Link>) {
    const { error } = await supabase.from("travel_links").update(patch).eq("id", id);
    if (error) return feedback.fail(error);
    feedback.ok(a.saved);
    void load();
  }
  async function remove(id: string) {
    const { error } = await supabase.from("travel_links").delete().eq("id", id);
    if (error) return feedback.fail(error);
    feedback.ok(a.removed);
    void load();
  }

  const label = "block text-sm font-medium";
  return (
    <section className={card} aria-labelledby="links-admin-heading">
      <h2 id="links-admin-heading" className="text-lg font-bold text-sea-900">{a.linksTitle}</h2>
      <p className="mt-1 text-sm text-slate-700">{a.linksIntro}</p>
      {feedback.node}
      <ul className="mt-3 divide-y divide-slate-100">
        {rows.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2" data-travel-link={l.title_en}>
            <span className={l.active ? "" : "text-slate-500 line-through"}>
              <span className="text-sm text-slate-600">{t.travel.links.categories[l.category]} · </span>
              <span className="font-semibold">{l.title_en}</span>
              <span className="block break-all text-xs text-slate-500">{l.url}</span>
            </span>
            <span className="flex gap-2">
              <button type="button" className={buttonSecondary} onClick={() => update(l.id, { active: !l.active })}>{l.active ? a.hide : a.show}</button>
              <button type="button" className="text-sm font-semibold text-alert-700 underline" onClick={() => remove(l.id)}>{a.remove}</button>
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-4 grid gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-2">
        <label className={label}>{a.category}
          <select className={inputClass} value={f.category} onChange={(e) => set("category", e.target.value as Category)}>
            {byLabel(categories, (c) => t.travel.links.categories[c], locale).map((c) => <option key={c} value={c}>{t.travel.links.categories[c]}</option>)}
          </select>
        </label>
        <label className={label}>{a.url}<input className={inputClass} type="url" value={f.url} onChange={(e) => set("url", e.target.value)} /></label>
        <label className={label}>{a.titleEn}<input className={inputClass} maxLength={120} value={f.title_en} onChange={(e) => set("title_en", e.target.value)} /></label>
        <label className={label}>{a.titleCy}<input className={inputClass} lang="cy" maxLength={120} value={f.title_cy} onChange={(e) => set("title_cy", e.target.value)} /></label>
        <label className={label}>{a.descEn}<input className={inputClass} maxLength={300} value={f.description_en} onChange={(e) => set("description_en", e.target.value)} /></label>
        <label className={label}>{a.descCy}<input className={inputClass} lang="cy" maxLength={300} value={f.description_cy} onChange={(e) => set("description_cy", e.target.value)} /></label>
        <div className="sm:col-span-2">
          <button type="button" className={buttonPrimary} disabled={f.title_en.trim().length < 2 || !/^https:\/\/\S+$/.test(f.url.trim())} onClick={add}>{a.add}</button>
        </div>
      </div>
    </section>
  );
}
