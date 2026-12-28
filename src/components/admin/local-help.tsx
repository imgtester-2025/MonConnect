"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { buttonPrimary, card, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { helpTopics } from "@/lib/local-help";
import { byLabel } from "@/lib/sort";
import { pointFromHex } from "@/lib/weather";

type Values = Record<string, string>;
type Admin = ReturnType<typeof useAdmin>["t"]["admin"];
type Labels = Admin["localHelp"] & Admin["history"];
export interface Field {
  key: string;
  label: keyof Labels;
  /** An input type, or "textarea" for longer text. */
  type?: string;
  required?: boolean;
  max?: number;
  /** Shows a list to choose from instead of a box. */
  options?: [string, string][];
}
export interface Row {
  id: string;
  label: string;
  active: boolean;
  values: Values;
}

export const today = () => new Date().toISOString().slice(0, 10);
export const orNull = (v: string | undefined) => v?.trim() || null;
export const text = (v: unknown) => (v === null || v === undefined ? "" : String(v));

const shared: Field[] = [
  { key: "hours_en", label: "hoursEn", max: 160 }, { key: "hours_cy", label: "hoursCy", max: 160 },
  { key: "website", label: "website", type: "url", max: 300 }, { key: "source_url", label: "source", type: "url", required: true, max: 300 },
  { key: "notice_en", label: "noticeEn", max: 200 }, { key: "notice_cy", label: "noticeCy", max: 200 },
  { key: "notice_until", label: "noticeUntil", type: "date" }, { key: "checked_at", label: "checkedOn", type: "date", required: true },
];
const lineFields: Field[] = [
  { key: "name_en", label: "nameEn", required: true, max: 120 }, { key: "name_cy", label: "nameCy", required: true, max: 120 },
  { key: "about_en", label: "aboutEn", required: true, max: 300 }, { key: "about_cy", label: "aboutCy", required: true, max: 300 },
  { key: "telephone", label: "telephone", type: "tel", max: 20 }, { key: "text_number", label: "textNumber", type: "tel", max: 20 }, ...shared,
];
const placeFields: Field[] = [
  { key: "name", label: "nameEn", required: true, max: 160 }, { key: "name_cy", label: "nameCy", max: 160 },
  { key: "address", label: "address", required: true, max: 300 }, { key: "postcode", label: "postcode", required: true, max: 10 },
  { key: "lat", label: "lat", type: "number", required: true }, { key: "lon", label: "lon", type: "number", required: true },
  { key: "note_en", label: "aboutEn", max: 300 }, { key: "note_cy", label: "aboutCy", max: 300 },
  { key: "telephone", label: "telephone", type: "tel", max: 20 }, ...shared,
];

/** Picks a row (or a new one) and edits it. Row-level security limits the save to administrators. */
export function Editor({ title, intro, rows, fields, pick, blank, save }: {
  title: string; intro: string; rows: Row[]; fields: Field[];
  pick: { key: string; label: keyof Labels; options: [string, string][] };
  blank: Values; save: (id: string | null, values: Values, active: boolean) => Promise<{ error: unknown }>;
}) {
  const { t, locale } = useAdmin();
  // Shared field names come from localHelp; the history editors add their own.
  const a: Labels = { ...t.admin.history, ...t.admin.localHelp };
  const feedback = useFeedback(t);
  const [id, setId] = useState("");
  const [values, setValues] = useState<Values>(blank);
  const [active, setActive] = useState(true);
  const set = (key: string, v: string) => setValues({ ...values, [key]: v });
  return (
    <section className={card}>
      <h2 className="text-lg font-bold text-sea-900">{title}</h2>
      <p className="mt-1 text-sm text-slate-700">{intro}</p>
      <label className="mt-3 block max-w-md text-sm font-medium">
        {a.choose}
        <select className={inputClass} value={id} onChange={(e) => {
          const row = rows.find((r) => r.id === e.target.value);
          feedback.clear();
          setId(e.target.value);
          setValues(row?.values ?? blank);
          setActive(row?.active ?? true);
        }}>
          <option value="">{a.addNew}</option>
          {byLabel(rows, (r) => r.label, locale).map((r) => <option key={r.id} value={r.id}>{r.label}{r.active ? "" : ` (${a.hidden})`}</option>)}
        </select>
      </label>
      <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={async (e) => {
        e.preventDefault();
        const { error } = await save(id || null, values, active);
        if (error) return feedback.fail(error);
        feedback.ok(a.saved);
        if (!id) setValues(blank);
      }}>
        <label className="text-sm font-medium">
          {a[pick.label]}
          <select className={inputClass} value={values[pick.key]} onChange={(e) => set(pick.key, e.target.value)}>
            {byLabel(pick.options, ([, l]) => l, locale).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        {fields.map((f) => (
          <label key={f.key} className="text-sm font-medium">
            {a[f.label]}
            {f.options ? (
              <select className={inputClass} value={values[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)}>
                {f.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            ) : f.type === "textarea" ? (
              <textarea className={inputClass} rows={5} required={f.required} maxLength={f.max} value={values[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)} />
            ) : <input className={inputClass} type={f.type ?? "text"} step={f.type === "number" ? "any" : undefined} required={f.required} maxLength={f.max}
              max={f.key === "checked_at" ? today() : undefined} value={values[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)} />}
          </label>
        ))}
        <label className="flex items-center gap-2 text-sm font-medium sm:col-span-2">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> {a.show}
        </label>
        <div className="sm:col-span-2"><button type="submit" className={buttonPrimary}>{a.save}</button></div>
      </form>
      {feedback.node}
    </section>
  );
}

export function HelpLinesAdmin() {
  const { supabase, t, locale } = useAdmin();
  const a = t.admin.localHelp;
  const [rows, setRows] = useState<Row[]>([]);
  const load = useCallback(async () => {
    const { data } = await supabase.from("help_lines").select("*").order("sort_order");
    setRows(((data ?? []) as (Record<string, unknown> & { id: string; active: boolean })[]).map((r) => ({
      id: r.id, active: r.active, label: text(locale === "cy" ? r.name_cy : r.name_en),
      values: Object.fromEntries(["topic", ...lineFields.map((f) => f.key)].map((k) => [k, text(r[k])])),
    })));
  }, [supabase, locale]);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <Editor title={a.linesTitle} intro={a.linesIntro} rows={rows} fields={lineFields} blank={{ topic: "talk", checked_at: today() }}
      pick={{ key: "topic", label: "topic", options: helpTopics.map((k) => [k, t.helpNear.topics[k]]) }}
      save={async (id, v, active) => {
        const row = { active, topic: v.topic, ...Object.fromEntries(lineFields.map((f) => [f.key, orNull(v[f.key])])) };
        const slug = `${(v.name_en ?? "").normalize("NFD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "line"}-${Date.now().toString(36)}`;
        const { error } = id ? await supabase.from("help_lines").update(row).eq("id", id) : await supabase.from("help_lines").insert({ ...row, slug });
        if (!error) await load();
        return { error };
      }} />
  );
}

const detailKeys = ["hours_en", "hours_cy", "note_en", "note_cy", "notice_en", "notice_cy", "notice_until"];

export function HelpPlacesAdmin() {
  const { supabase, t, locale } = useAdmin();
  const a = t.admin.localHelp;
  const [rows, setRows] = useState<Row[]>([]);
  const load = useCallback(async () => {
    const { data } = await supabase.from("community_services").select("*").eq("source", "manual").in("kind", ["food_bank", "advice"]).order("name");
    setRows(((data ?? []) as (Record<string, unknown> & { id: string; active: boolean; point: string | null; details: Record<string, unknown> })[]).map((r) => {
      const at = pointFromHex(r.point);
      const flat: Record<string, unknown> = { ...r.details, ...r, lat: at?.lat, lon: at?.lon, checked_at: text(r.checked_at).slice(0, 10) };
      return {
        id: r.id, active: r.active, label: text((locale === "cy" && r.name_cy) || r.name),
        values: Object.fromEntries(["kind", ...placeFields.map((f) => f.key)].map((k) => [k, text(flat[k])])),
      };
    }));
  }, [supabase, locale]);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <Editor title={a.placesTitle} intro={a.placesIntro} rows={rows} fields={placeFields} blank={{ kind: "food_bank", checked_at: today() }}
      pick={{ key: "kind", label: "kind", options: (["food_bank", "advice"] as const).map((k) => [k, t.helpNear.kinds[k]]) }}
      save={async (id, v, active) => {
        const row = {
          active, kind: v.kind, name: orNull(v.name), name_cy: orNull(v.name_cy), address: orNull(v.address), postcode: orNull(v.postcode)?.toUpperCase(),
          telephone: orNull(v.telephone), website: orNull(v.website), source_url: orNull(v.source_url), checked_at: v.checked_at,
          point: `SRID=4326;POINT(${Number(v.lon)} ${Number(v.lat)})`,
          details: Object.fromEntries(detailKeys.flatMap((k) => (orNull(v[k]) ? [[k, orNull(v[k])]] : []))),
        };
        const { error } = id ? await supabase.from("community_services").update(row).eq("id", id)
          : await supabase.from("community_services").insert({ ...row, source: "manual", source_ref: `help/${crypto.randomUUID()}` });
        if (!error) await load();
        return { error };
      }} />
  );
}
