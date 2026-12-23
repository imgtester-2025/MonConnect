"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { buttonPrimary, buttonSecondary, card, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { formatDay } from "@/components/marketplace/shared";
import { ferryDirections, hhmm, holyheadNow, type FerryDirection, type FerryOperator, type FerrySailing } from "@/lib/ferries";
import { format } from "@/lib/i18n";

/** The ferry timetable: add sailings, set their last day, and confirm they still match the operator's. */
export function AdminFerries() {
  const { supabase, t, locale } = useAdmin();
  const a = t.admin.travel.ferries;
  const f = t.travel.ferries;
  const feedback = useFeedback(t);
  const [operators, setOperators] = useState<FerryOperator[]>([]);
  const [rows, setRows] = useState<FerrySailing[]>([]);
  const today = holyheadNow(new Date()).date;
  const blank = { operator_id: "", direction: "from_holyhead" as FerryDirection, departs: "", arrives: "", first_date: today, last_date: "" };
  const [n, setN] = useState(blank);
  const set = <K extends keyof typeof blank>(k: K, v: (typeof blank)[K]) => setN((p) => ({ ...p, [k]: v }));

  const load = useCallback(async () => {
    const [o, s] = await Promise.all([
      supabase.from("transport_operators").select("id, name, name_cy, website, status_url").eq("mode", "ferry").order("name"),
      supabase.from("ferry_sailings").select("id, operator_id, direction, departs, arrives, first_date, last_date, checked_on").order("first_date").order("direction").order("departs"),
    ]);
    const error = o.error ?? s.error;
    if (error) return feedback.fail(error);
    setOperators(o.data as FerryOperator[]);
    setRows(s.data as FerrySailing[]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => {
    void load();
  }, [load]);

  async function done(result: PromiseLike<{ error: { message: string } | null }>, message: string) {
    feedback.clear();
    const { error } = await result;
    if (error) return feedback.fail(error);
    feedback.ok(message);
    void load();
    return true;
  }
  const table = () => supabase.from("ferry_sailings");
  async function add() {
    const row = { ...n, operator_id: n.operator_id || operators[0]?.id, last_date: n.last_date || null };
    if (await done(table().insert(row), a.added)) setN((p) => ({ ...p, departs: "", arrives: "" }));
  }

  const label = "block text-sm font-medium";
  return (
    <section className={card} aria-labelledby="ferries-admin-heading">
      <h2 id="ferries-admin-heading" className="text-lg font-bold text-sea-900">{a.title}</h2>
      <p className="mt-1 text-sm text-slate-700">{a.intro}</p>
      {feedback.node}
      {operators.map((o) => {
        const own = rows.filter((r) => r.operator_id === o.id);
        return (
          <div key={o.id} className="mt-4" data-ferry-admin={o.name}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold text-sea-900">{o.name}</h3>
              {own.length > 0 && (
                <button type="button" className={buttonSecondary} onClick={() => done(table().update({ checked_on: today }).eq("operator_id", o.id), a.confirmed)}>{a.confirm}</button>
              )}
            </div>
            {own.length === 0 ? <p className="text-sm text-slate-600">{a.none}</p> : (
              <ul className="mt-1 divide-y divide-slate-100 text-sm">
                {own.map((r) => (
                  <li key={r.id} className={`flex flex-wrap items-center gap-x-4 gap-y-1 py-2 ${r.last_date && r.last_date < today ? "text-slate-500" : ""}`}>
                    <span className="w-40">{f.directions[r.direction]}</span>
                    <span className="font-semibold tabular-nums">{hhmm(r.departs)} – {hhmm(r.arrives)}</span>
                    <span>{format(a.from, { date: formatDay(r.first_date, locale) })}</span>
                    <label className="flex items-center gap-2">{a.lastDate}
                      <input type="date" className="rounded-md border border-slate-300 px-2 py-1" min={r.first_date} value={r.last_date ?? ""}
                        onChange={(e) => done(table().update({ last_date: e.target.value || null }).eq("id", r.id), t.admin.travel.saved)} />
                    </label>
                    <button type="button" className="ml-auto font-semibold text-alert-700 underline" onClick={() => done(table().delete().eq("id", r.id), a.removed)}>{t.admin.travel.remove}</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
      <div className="mt-4 grid gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-3">
        <label className={label}>{a.operator}
          <select className={inputClass} value={n.operator_id || operators[0]?.id || ""} onChange={(e) => set("operator_id", e.target.value)}>
            {operators.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </label>
        <label className={label}>{a.direction}
          <select className={inputClass} value={n.direction} onChange={(e) => set("direction", e.target.value as FerryDirection)}>
            {ferryDirections.map((d) => <option key={d} value={d}>{f.directions[d]}</option>)}
          </select>
        </label>
        <span className="hidden sm:block" />
        <label className={label}>{a.departs}<input type="time" className={inputClass} value={n.departs} onChange={(e) => set("departs", e.target.value)} /></label>
        <label className={label}>{a.arrives}<input type="time" className={inputClass} value={n.arrives} onChange={(e) => set("arrives", e.target.value)} /></label>
        <span className="hidden sm:block" />
        <label className={label}>{a.firstDate}<input type="date" className={inputClass} value={n.first_date} onChange={(e) => set("first_date", e.target.value)} /></label>
        <label className={label}>{a.lastDateOptional}<input type="date" className={inputClass} min={n.first_date} value={n.last_date} onChange={(e) => set("last_date", e.target.value)} /></label>
        <div className="sm:col-span-3">
          <button type="button" className={buttonPrimary} disabled={!n.departs || !n.arrives || !n.first_date || !operators.length} onClick={add}>{a.add}</button>
        </div>
      </div>
    </section>
  );
}
