"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { buttonPrimary, buttonSecondary, card, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { formatDay } from "@/components/marketplace/shared";
import type { ExploreArea } from "@/lib/explore";
import { format } from "@/lib/i18n";
import { googleMapsUrl } from "@/lib/live-map";

type Status = "waiting" | "approved" | "declined";
type CostName = "entry" | "parking";
interface Row {
  id: string;
  area: ExploreArea;
  kind: "attraction" | "gem";
  status: Status;
  name_en: string;
  name_cy: string;
  why_en: string;
  why_cy: string;
  note_en: string | null;
  note_cy: string | null;
  lat: number;
  lon: number;
  destination: string | null;
  entry: "open" | "free" | "paid" | null;
  entry_en: string | null;
  entry_cy: string | null;
  entry_url: string | null;
  entry_until: string | null;
  entry_checked: string;
  parking: "free" | "paid" | "none" | null;
  parking_en: string | null;
  parking_cy: string | null;
  parking_url: string | null;
  parking_until: string | null;
  parking_checked: string;
  source_name: string;
  source_url: string;
  due: boolean;
}
type Act = (row: Row, patch: Partial<Row>, message: string) => Promise<boolean>;

const link = "min-w-0 font-semibold text-teal-700 underline [overflow-wrap:anywhere]";
const away = { target: "_blank", rel: "noopener noreferrer" };
const statusTone: Record<Status, string> = { waiting: "bg-alert-100 text-alert-700", approved: "bg-teal-100 text-teal-700", declined: "bg-slate-100 text-slate-700" };
const isoDay = () => new Date().toISOString().slice(0, 10);

/** Explore Anglesey: hidden gems to approve, prices to check again, and the wording of every place. */
export function AdminExplore() {
  const { supabase, t } = useAdmin();
  const a = t.spots.admin;
  const feedback = useFeedback(t);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_explore_spots");
    if (error) return feedback.fail(error);
    setRows((data as Row[] | null) ?? []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => { void load(); }, [load]);

  const act: Act = async (row, patch, message) => {
    setBusy(true);
    feedback.clear();
    const { error } = await supabase.from("explore_spots").update(patch).eq("id", row.id);
    setBusy(false);
    if (error) {
      feedback.fail(error);
      return false;
    }
    feedback.ok(message);
    void load();
    return true;
  };

  const gems = rows?.filter((r) => r.status === "waiting") ?? [];
  const due = rows?.filter((r) => r.due) ?? [];
  return (
    <>
      {feedback.node}
      <section className={card} aria-labelledby="gems-heading" data-gems>
        <h2 id="gems-heading" className="text-lg font-bold text-sea-900">{a.gemsTitle}</h2>
        <p className="mt-1 max-w-prose text-sm text-slate-600">{a.gemsIntro}</p>
        {rows && gems.length === 0 && <p className="mt-3 text-slate-700">{a.gemsNone}</p>}
        <ul className="mt-2 divide-y divide-slate-100">
          {gems.map((r) => (
            <li key={r.id} className="py-3 text-sm" data-gem={r.name_en}>
              <Summary r={r} />
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={buttonPrimary} disabled={busy} aria-label={`${a.approve}: ${r.name_en}`} onClick={() => act(r, { status: "approved" }, format(a.approved, { name: r.name_en }))}>{a.approve}</button>
                <button type="button" className={buttonSecondary} disabled={busy} aria-label={`${a.decline}: ${r.name_en}`} onClick={() => act(r, { status: "declined" }, format(a.declined, { name: r.name_en }))}>{a.decline}</button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className={card} aria-labelledby="spot-prices-heading" data-spot-prices>
        <h2 id="spot-prices-heading" className="text-lg font-bold text-sea-900">{a.pricesTitle}</h2>
        <p className="mt-1 max-w-prose text-sm text-slate-600">{a.pricesIntro}</p>
        {rows && due.length === 0 && <p className="mt-3 text-slate-700">{a.pricesNone}</p>}
        <ul className="mt-2 divide-y divide-slate-100">
          {due.map((r) => <PriceRow key={r.id} r={r} act={act} busy={busy} />)}
        </ul>
      </section>

      <section className={card} aria-labelledby="spots-heading">
        <h2 id="spots-heading" className="text-lg font-bold text-sea-900">{a.allTitle}</h2>
        <ul className="mt-2 divide-y divide-slate-100">
          {rows?.map((r) => <SpotRow key={r.id} r={r} act={act} busy={busy} />)}
        </ul>
      </section>
    </>
  );
}

function Summary({ r }: { r: Row }) {
  const { t, locale } = useAdmin();
  return (
    <>
      <h3 className="text-base font-bold text-sea-900 [overflow-wrap:anywhere]">{r.name_en} <span className="font-normal text-slate-600">· {t.spots.areas[r.area]}</span></h3>
      <p className="mt-1 max-w-prose text-slate-800">{locale === "cy" ? r.why_cy : r.why_en}</p>
      {r.note_en && <p className="mt-1 max-w-prose text-slate-800"><strong>{t.spots.note}:</strong> {locale === "cy" ? r.note_cy : r.note_en}</p>}
      <CostSummary r={r} name="entry" />
      <CostSummary r={r} name="parking" />
      <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
        <a className={link} href={googleMapsUrl({ lat: r.lat, lon: r.lon, destination: r.destination ?? undefined }, "driving")} {...away} aria-label={`${t.spots.admin.map}: ${r.name_en}`}>{t.spots.admin.map}</a>
        <a className={link} href={r.source_url} {...away}>{r.source_name}</a>
      </p>
    </>
  );
}

function CostSummary({ r, name }: { r: Row; name: CostName }) {
  const { t, locale } = useAdmin();
  const s = t.spots;
  const kind = r[name];
  const text = (locale === "cy" ? r[`${name}_cy`] : r[`${name}_en`]) ?? (kind ? { open: s.open, free: s.free, paid: s.paid, none: s.noParking }[kind] : s.unknown);
  const url = r[`${name}_url`];
  return (
    <p className="mt-1 text-slate-800">
      <strong>{s[name]}:</strong> {text}
      {url && <> · <a className={link} href={url} {...away} aria-label={`${s.admin.official}: ${r.name_en}, ${s[name]}`}>{s.admin.official}</a> · {format(s.checked, { date: formatDay(r[`${name}_checked`], locale) })}</>}
    </p>
  );
}

/** What "still right" saves: both checked today, and an end date that has passed is taken off. */
function confirmed(r: Row): Partial<Row> {
  return {
    entry_checked: isoDay(), parking_checked: isoDay(),
    ...(r.entry_until && r.entry_until < isoDay() ? { entry_until: null } : {}),
    ...(r.parking_until && r.parking_until < isoDay() ? { parking_until: null } : {}),
  };
}

function PriceRow({ r, act, busy }: { r: Row; act: Act; busy: boolean }) {
  const { t } = useAdmin();
  const a = t.spots.admin;
  const [editing, setEditing] = useState(false);
  return (
    <li className="py-3 text-sm" data-price-due={r.name_en}>
      <h3 className="text-base font-bold text-sea-900 [overflow-wrap:anywhere]">{r.name_en}</h3>
      <CostSummary r={r} name="entry" />
      <CostSummary r={r} name="parking" />
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={buttonPrimary} disabled={busy} aria-label={`${a.still}: ${r.name_en}`} onClick={() => act(r, confirmed(r), format(a.confirmed, { name: r.name_en }))}>{a.still}</button>
        <button type="button" className={buttonSecondary} aria-expanded={editing} aria-label={`${a.edit}: ${r.name_en}`} onClick={() => setEditing((v) => !v)}>{a.edit}</button>
      </div>
      {editing && <Editor r={r} act={act} busy={busy} onDone={() => setEditing(false)} />}
    </li>
  );
}

function SpotRow({ r, act, busy }: { r: Row; act: Act; busy: boolean }) {
  const { t } = useAdmin();
  const a = t.spots.admin;
  const [editing, setEditing] = useState(false);
  return (
    <li className="py-3 text-sm" data-spot-row={r.name_en}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 [overflow-wrap:anywhere]"><span className="font-semibold">{r.name_en}</span> <span className="text-slate-600">· {t.spots.areas[r.area]}{r.kind === "gem" && ` · ${t.spots.gem}`}</span></p>
        <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${statusTone[r.status]}`}>{a.statuses[r.status]}</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={buttonSecondary} aria-expanded={editing} aria-label={`${a.edit}: ${r.name_en}`} onClick={() => setEditing((v) => !v)}>{editing ? a.cancel : a.edit}</button>
        {r.status === "approved" && <button type="button" className={buttonSecondary} disabled={busy} aria-label={`${a.decline}: ${r.name_en}`} onClick={() => act(r, { status: "declined" }, format(a.declined, { name: r.name_en }))}>{a.decline}</button>}
        {r.status === "declined" && <button type="button" className={buttonSecondary} disabled={busy} aria-label={`${a.approve}: ${r.name_en}`} onClick={() => act(r, { status: "approved" }, format(a.approved, { name: r.name_en }))}>{a.approve}</button>}
      </div>
      {editing && <Editor r={r} act={act} busy={busy} onDone={() => setEditing(false)} />}
    </li>
  );
}

const pairs = ["why", "note", "entry", "parking"] as const;
type Field = `${(typeof pairs)[number]}_${"en" | "cy"}`;

/** Wording and amounts, in both languages. Saving a changed amount also marks it as checked today. */
function Editor({ r, act, busy, onDone }: { r: Row; act: Act; busy: boolean; onDone: () => void }) {
  const { t } = useAdmin();
  const a = t.spots.admin;
  const editable = pairs.filter((p) => (p !== "entry" && p !== "parking") || (r[p] && r[`${p}_url`]));
  const [f, setF] = useState<Record<Field, string>>(() => ({
    why_en: r.why_en, why_cy: r.why_cy, note_en: r.note_en ?? "", note_cy: r.note_cy ?? "",
    entry_en: r.entry_en ?? "", entry_cy: r.entry_cy ?? "", parking_en: r.parking_en ?? "", parking_cy: r.parking_cy ?? "",
  }));
  const [until, setUntil] = useState({ entry: r.entry_until ?? "", parking: r.parking_until ?? "" });
  const half = editable.some((p) => !f[`${p}_en`].trim() !== !f[`${p}_cy`].trim());
  const short = f.why_en.trim().length < 10 || f.why_cy.trim().length < 10;

  const save = async () => {
    const patch: Partial<Row> = { why_en: f.why_en.trim(), why_cy: f.why_cy.trim(), note_en: f.note_en.trim() || null, note_cy: f.note_cy.trim() || null };
    for (const c of ["entry", "parking"] as const) {
      if (!editable.includes(c)) continue;
      const [en, cy, end] = [f[`${c}_en`].trim() || null, f[`${c}_cy`].trim() || null, until[c] || null];
      const changed = en !== r[`${c}_en`] || cy !== r[`${c}_cy`] || end !== r[`${c}_until`];
      if (changed) Object.assign(patch, { [`${c}_en`]: en, [`${c}_cy`]: cy, [`${c}_until`]: end, [`${c}_checked`]: isoDay() });
    }
    if (await act(r, patch, format(a.saved, { name: r.name_en }))) onDone();
  };

  return (
    <div className="mt-3 grid gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-2">
      {editable.map((p) => (["en", "cy"] as const).map((lang) => {
        const key: Field = `${p}_${lang}`;
        return (
          <label key={key} className="block text-sm font-medium">{a.fields[key]}
            <textarea className={inputClass} lang={lang} rows={3} maxLength={p === "why" ? 400 : 300} value={f[key]} onChange={(e) => setF((old) => ({ ...old, [key]: e.target.value }))} />
          </label>
        );
      }))}
      {(["entry", "parking"] as const).filter((c) => editable.includes(c)).map((c) => (
        <label key={c} className="block text-sm font-medium">{c === "entry" ? a.entryUntil : a.parkingUntil}
          <input type="date" className={inputClass} value={until[c]} onChange={(e) => setUntil((old) => ({ ...old, [c]: e.target.value }))} />
        </label>
      ))}
      {half && <p className="text-alert-700 sm:col-span-2">{a.both}</p>}
      <div className="sm:col-span-2">
        <button type="button" className={buttonPrimary} disabled={busy || half || short} onClick={save}>{a.save}</button>
      </div>
    </div>
  );
}
