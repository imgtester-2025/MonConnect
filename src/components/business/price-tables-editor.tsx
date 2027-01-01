"use client";

import { useId, useState } from "react";
import { inputClass } from "@/components/auth/field";
import { buttonPrimary, buttonSecondary } from "@/components/admin/ui";
import type { OrgContext } from "@/components/business/dashboard";
import { smallButton, type Run } from "@/components/business/items-editor";
import { PriceTableView } from "@/components/business/price-table";
import { fieldLabel } from "@/components/marketplace/shared";
import {
  addColumn, cleanTable, draftFrom, emptyRow, nameColumns, newDraft, removeColumn, setCell, swap, tableLimits, tableProblem, TICK,
  type SavedTable, type TableDraft, type TableProblem,
} from "@/lib/business/price-tables";
import { format } from "@/lib/i18n";
import { getSupabase } from "@/lib/supabase/client";

/** The owner's package tables: add, edit, reorder and delete. */
export function PriceTablesEditor({ ctx, tables, run }: { ctx: OrgContext; tables: SavedTable[]; run: Run }) {
  const supabase = getSupabase()!;
  const s = ctx.t.business.priceTables;
  const k = ctx.t.business.tailored;
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const move = (at: number, by: 1 | -1) => run((async () => {
    for (const [n, t] of swap(tables, at, by).entries()) {
      if (t.position === n) continue;
      const { error } = await supabase.from("business_price_tables").update({ position: n }).eq("id", t.id);
      if (error) return { error };
    }
    return { error: null };
  })());

  return (
    <section className="space-y-4 rounded-xl bg-white p-5 shadow-sm" data-price-tables>
      <div>
        <h3 className="text-lg font-bold text-sea-900">{s.title}</h3>
        <p className="mt-1 text-sm text-slate-600">{s.intro}</p>
      </div>
      {tables.map((t, n) => {
        const name = t.title ?? format(s.untitled, { number: n + 1 });
        if (editing === t.id) return <TableForm key={t.id} ctx={ctx} table={t} position={t.position} run={run} onClose={() => setEditing(null)} />;
        return (
          <div key={t.id} className="flex flex-wrap items-start justify-between gap-2 border-t border-slate-200 pt-3">
            <div className="min-w-40 flex-1">
              <p className="break-words font-semibold">{name}</p>
              <p className="break-words text-sm text-slate-600">{t.columns.join(" · ")}</p>
            </div>
            {deleting === t.id ? (
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm">{s.confirmDelete}</p>
                <button type="button" className={buttonPrimary} onClick={() => void run(supabase.from("business_price_tables").delete().eq("id", t.id))}>{ctx.t.business.content.delete}</button>
                <button type="button" className={buttonSecondary} onClick={() => setDeleting(null)}>{k.cancel}</button>
              </div>
            ) : (
              <div className="flex flex-wrap gap-1">
                <button type="button" className={smallButton} disabled={n === 0} aria-label={format(k.up, { name })} onClick={() => void move(n, -1)}><span aria-hidden="true">↑</span></button>
                <button type="button" className={smallButton} disabled={n === tables.length - 1} aria-label={format(k.down, { name })} onClick={() => void move(n, 1)}><span aria-hidden="true">↓</span></button>
                <button type="button" className={smallButton} aria-label={format(k.editTitle, { name })} onClick={() => setEditing(t.id)}>{k.edit}</button>
                <button type="button" className={smallButton} aria-label={format(k.remove, { name })} onClick={() => setDeleting(t.id)}>{ctx.t.business.content.delete}</button>
              </div>
            )}
          </div>
        );
      })}
      {editing === "new" ? <TableForm ctx={ctx} position={Math.max(-1, ...tables.map((t) => t.position)) + 1} run={run} onClose={() => setEditing(null)} />
        : tables.length < tableLimits.tables && <button type="button" className={buttonPrimary} onClick={() => setEditing("new")}>{s.add}</button>}
    </section>
  );
}

function TableForm({ ctx, table, position, run, onClose }: { ctx: OrgContext; table?: SavedTable; position: number; run: Run; onClose: () => void }) {
  const supabase = getSupabase()!;
  const id = useId();
  const s = ctx.t.business.priceTables;
  const k = ctx.t.business.tailored;
  const [d, setD] = useState<TableDraft>(() => (table ? draftFrom(table) : newDraft(s.price)));
  const [problem, setProblem] = useState<TableProblem | null>(null);
  const [busy, setBusy] = useState(false);
  const clean = cleanTable(d);
  const columnName = (i: number) => d.columns[i].trim() || format(s.packageNumber, { number: i + 1 });
  const rowName = (i: number) => d.rows[i].label.trim() || format(s.rowNumber, { number: i + 1 });
  const setRow = (at: number, change: Partial<TableDraft["rows"][number]>) => setD({ ...d, rows: d.rows.map((r, i) => (i === at ? { ...r, ...change } : r)) });

  async function save(ev: React.FormEvent) {
    ev.preventDefault();
    const wrong = tableProblem(clean);
    setProblem(wrong);
    if (wrong) return;
    setBusy(true);
    const ok = await run(table
      ? supabase.from("business_price_tables").update({ ...clean }).eq("id", table.id)
      : supabase.from("business_price_tables").insert({ ...clean, organisation_id: ctx.org.id, position }));
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <form className="space-y-4 border-t border-slate-200 pt-3" onSubmit={(ev) => void save(ev)} data-table-form>
      <label className={fieldLabel}>
        {s.tableTitle}
        <input value={d.title} onChange={(ev) => setD({ ...d, title: ev.target.value })} maxLength={tableLimits.title} className={inputClass} aria-describedby={`${id}-title`} />
        <span id={`${id}-title`} className="mt-0.5 block text-xs font-normal text-slate-500">{s.tableTitleHint}</span>
      </label>

      <fieldset className="space-y-2">
        <legend className="font-semibold text-sea-900">{s.packages}</legend>
        <ul className="grid gap-2 sm:grid-cols-2">
          {d.columns.map((c, i) => (
            <li key={i} className="flex gap-1">
              <input value={c} onChange={(ev) => setD({ ...d, columns: d.columns.map((x, j) => (j === i ? ev.target.value : x)) })} maxLength={tableLimits.column}
                aria-label={format(s.packageNumber, { number: i + 1 })} placeholder={format(s.packageNumber, { number: i + 1 })} className={inputClass} />
              <button type="button" className={smallButton} disabled={d.columns.length === 1} aria-label={format(k.remove, { name: columnName(i) })} onClick={() => setD(removeColumn(d, i))}><span aria-hidden="true">✕</span></button>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonSecondary} disabled={d.columns.length >= tableLimits.columns} onClick={() => setD(addColumn(d))}>{s.addPackage}</button>
          {d.columns.every((c) => !c.trim()) && <button type="button" className={buttonSecondary} onClick={() => setD(nameColumns(d, [...s.medals]))}>{s.useMedals}</button>}
        </div>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="font-semibold text-sea-900">{s.rows}</legend>
        <p className="text-sm text-slate-600">{s.rowsHint}</p>
        <ul className="space-y-3">
          {d.rows.map((r, n) => (
            <li key={n} className="space-y-2 rounded-lg bg-sand-100 p-3" data-row={n + 1}>
              <div className="flex flex-wrap items-center gap-2">
                <input value={r.label} onChange={(ev) => setRow(n, { label: ev.target.value })} maxLength={tableLimits.label}
                  aria-label={format(s.rowNumber, { number: n + 1 })} placeholder={s.rowPlaceholder} className={`${inputClass} min-w-40 flex-1`} />
                <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={r.strong} onChange={(ev) => setRow(n, { strong: ev.target.checked })} />{s.bold}</label>
                <div className="flex gap-1">
                  <button type="button" className={smallButton} disabled={n === 0} aria-label={format(k.up, { name: rowName(n) })} onClick={() => setD({ ...d, rows: swap(d.rows, n, -1) })}><span aria-hidden="true">↑</span></button>
                  <button type="button" className={smallButton} disabled={n === d.rows.length - 1} aria-label={format(k.down, { name: rowName(n) })} onClick={() => setD({ ...d, rows: swap(d.rows, n, 1) })}><span aria-hidden="true">↓</span></button>
                  <button type="button" className={smallButton} disabled={d.rows.length === 1} aria-label={format(k.remove, { name: rowName(n) })} onClick={() => setD({ ...d, rows: d.rows.filter((_, i) => i !== n) })}><span aria-hidden="true">✕</span></button>
                </div>
              </div>
              <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {r.cells.map((c, i) => (
                  <li key={i} className="min-w-0">
                    <p className="truncate text-xs text-slate-600" aria-hidden="true">{columnName(i)}</p>
                    <div className="flex items-center gap-1">
                      <button type="button" aria-pressed={c === TICK} aria-label={format(s.tick, { row: rowName(n), name: columnName(i) })}
                        className="shrink-0 rounded border border-slate-300 bg-white px-2 py-2 text-sm aria-pressed:border-teal-600 aria-pressed:bg-teal-600 aria-pressed:text-white"
                        onClick={() => setD(setCell(d, n, i, c === TICK ? "" : TICK))}><span aria-hidden="true">{TICK}</span></button>
                      <input value={c === TICK ? "" : c} onChange={(ev) => setD(setCell(d, n, i, ev.target.value))} maxLength={tableLimits.cell}
                        aria-label={`${rowName(n)}, ${columnName(i)}`} className={`${inputClass} min-w-0`} />
                    </div>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
        <button type="button" className={buttonSecondary} disabled={d.rows.length >= tableLimits.rows} onClick={() => setD({ ...d, rows: [...d.rows, emptyRow(d.columns.length)] })}>{s.addRow}</button>
      </fieldset>

      <label className={fieldLabel}>
        {s.note}
        <textarea value={d.note} onChange={(ev) => setD({ ...d, note: ev.target.value })} rows={2} maxLength={tableLimits.note} className={inputClass} aria-describedby={`${id}-note`} />
        <span id={`${id}-note`} className="mt-0.5 block text-xs font-normal text-slate-500">{s.noteHint}</span>
      </label>

      {clean.rows.length > 0 && (
        <div className="min-w-0 rounded-xl ring-1 ring-slate-200">
          <p className="px-5 pt-3 text-xs font-semibold uppercase tracking-wide text-slate-600">{s.preview}</p>
          <PriceTableView table={{ ...clean, columns: d.columns.map((_, i) => columnName(i)) }} t={ctx.t} />
        </div>
      )}
      {problem && <p role="alert" className="text-sm text-alert-700">{s.problems[problem]}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={buttonPrimary} disabled={busy}>{s.save}</button>
        <button type="button" className={buttonSecondary} onClick={onClose}>{k.cancel}</button>
      </div>
    </form>
  );
}
