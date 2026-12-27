"use client";

import { useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { ADMIN_CHANGED, buttonPrimary, buttonSecondary, card, formatDate, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { publicEnv } from "@/lib/env";
import { format } from "@/lib/i18n";

const filters = ["shown", "none", "unread", "no_website", "all"] as const;
type Filter = (typeof filters)[number];
type Result = "found" | "none" | "unsure" | "changed" | "unreachable" | "blocked";

interface Status {
  scheduling_available: boolean;
  enabled: boolean;
  shown: number;
  review: number;
  none: number;
  unread: number;
  no_website: number;
  total: number;
  due: number;
  last_check: string | null;
}
interface Row {
  id: string;
  name: string;
  address: string | null;
  postcode: string | null;
  website: string | null;
  booking_url: string | null;
  mode: "auto" | "manual";
  status: string;
  last_result: Result | null;
  candidates: string[];
  checked_at: string | null;
}

const pageSize = 25;
const needsAttention = (r: Row) => r.mode === "auto" && r.status === "review";
const functionUrl = () => `${(publicEnv.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "")}/functions/v1/check-bookings`;

/** Goes up after every admin change, so both lists on the page stay in step. */
function useChanges(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const onChange = () => setVersion((n) => n + 1);
    window.addEventListener(ADMIN_CHANGED, onChange);
    return () => window.removeEventListener(ADMIN_CHANGED, onChange);
  }, []);
  return version;
}

/** The booking links only a person can settle: the ones counted beside this page in the menu. */
export function BookingsAttention() {
  const { supabase, t } = useAdmin();
  const a = t.bookings.admin.attention;
  const feedback = useFeedback(t);
  const version = useChanges();
  const [rows, setRows] = useState<Row[] | null>(null);

  useEffect(() => {
    let current = true;
    void supabase.rpc("admin_bookings_list", { p_show: "review", p_limit: 300 }).then(({ data, error }) => {
      if (!current) return;
      if (error) return feedback.fail(error);
      setRows((data as Row[] | null) ?? []);
    });
    return () => { current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, version]);

  const waiting = rows !== null && rows.length > 0;
  return (
    <section className={waiting ? "rounded-lg border-2 border-alert-700 bg-alert-100 p-5" : card} aria-labelledby="bookings-attention-heading" data-bookings-attention>
      <h2 id="bookings-attention-heading" className={`scroll-mt-24 text-lg font-bold ${waiting ? "text-alert-700" : "text-sea-900"}`}>{a.title}</h2>
      {rows && <p className="mt-1 text-sm text-slate-800">{rows.length === 0 ? a.none : rows.length === 1 ? a.one : format(a.many, { count: rows.length })}</p>}
      {feedback.node}
      {waiting && (
        <ul className="mt-3 space-y-3">
          {rows.map((r) => <AttentionRow key={`${r.id}:${r.checked_at}`} row={r} onSaved={() => feedback.ok(format(a.done, { name: r.name }))} />)}
        </ul>
      )}
    </section>
  );
}

function AttentionRow({ row, onSaved }: { row: Row; onSaved: () => void }) {
  const { t, locale } = useAdmin();
  const a = t.bookings.admin;
  const { save, busy, feedback } = useSaveBooking(row, onSaved);
  const [editing, setEditing] = useState(false);
  // A link hidden because the website changed can be shown again.
  const links = [...new Set([...(row.booking_url ? [row.booking_url] : []), ...row.candidates])];

  return (
    <li className="rounded-md bg-white p-4 text-sm" data-booking-attention={row.name}>
      <h3 className="text-base font-bold text-sea-900">{row.name}</h3>
      <p className="text-slate-600">{[row.address, row.postcode].filter(Boolean).join(", ")}</p>
      <p className="mt-2 text-slate-800">{row.last_result === "changed" ? a.attention.changed : a.attention.unsure}</p>
      {row.website && <p className="mt-2">{a.website}: <a className={linkClass} href={row.website} target="_blank" rel="noopener noreferrer">{row.website}</a></p>}
      <ul className="mt-2 space-y-2">
        {links.map((url) => (
          <li key={url} className="flex flex-wrap items-center gap-2">
            <span className="min-w-0">{t.bookings.book}: <a className={linkClass} href={url} target="_blank" rel="noopener noreferrer">{url}</a></span>
            <button type="button" className={buttonPrimary} disabled={busy} onClick={() => save("link", { url })}>{a.use}</button>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={buttonSecondary} disabled={busy} onClick={() => save("never")}>{a.attention.dontShow}</button>
        <button type="button" className={buttonSecondary} aria-expanded={editing} onClick={() => setEditing((v) => !v)}>{a.attention.other}</button>
      </div>
      {editing && <BookingEditor row={row} busy={busy} save={save} />}
      {row.checked_at && <p className="mt-2 text-xs text-slate-600">{format(a.checkedOn, { date: formatDate(row.checked_at, locale) })}</p>}
      {feedback.node}
    </li>
  );
}

/** Administrator tools for the "Book a table" links on Eat & Drink. */
export function AdminBookings() {
  const { supabase, t, locale } = useAdmin();
  const a = t.bookings.admin;
  const feedback = useFeedback(t);
  const [status, setStatus] = useState<Status | null>(null);
  const [filter, setFilter] = useState<Filter>("shown");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const version = useChanges();

  useEffect(() => {
    void supabase.rpc("admin_bookings_status").then(({ data, error }) => (error ? feedback.fail(error) : setStatus(data as Status)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, version]);
  useEffect(() => {
    let current = true;
    const timer = setTimeout(async () => {
      const { data, error } = await supabase.rpc("admin_bookings_list", { p_show: filter, p_query: query, p_limit: limit + 1 });
      if (!current) return;
      if (error) return feedback.fail(error);
      setRows(data as Row[]);
    }, 250);
    return () => { current = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, filter, query, limit, version]);

  async function toggle(on: boolean) {
    setBusy(true);
    feedback.clear();
    const { data, error } = await supabase.rpc("admin_set_booking_schedule", { p_enabled: on, p_function_url: on ? functionUrl() : null });
    setBusy(false);
    if (error) return feedback.fail(error);
    setStatus(data as Status);
    feedback.ok(on ? a.turnedOn : a.turnedOff);
  }
  async function checkNow() {
    setBusy(true);
    feedback.clear();
    const { data, error } = await supabase.functions.invoke("check-bookings", { body: {} });
    setBusy(false);
    if (error) {
      const code = (error as { context?: { status?: number } }).context?.status;
      return feedback.fail(code === undefined || code === 404 ? new Error(a.unavailable) : error);
    }
    feedback.ok(format(a.checked, { count: (data as { results: { error?: string }[] }).results.filter((r) => !r.error).length }));
  }

  return (
    <section className={card} aria-labelledby="bookings-heading" data-admin-bookings>
      <h2 id="bookings-heading" className="text-lg font-bold text-sea-900">{a.title}</h2>
      <p className="mt-1 text-sm text-slate-700">{a.intro}</p>
      {status && (
        <div className="mt-3 space-y-2 text-sm text-slate-700">
          <p data-bookings-summary>{format(a.summary, { shown: status.shown, total: status.total, review: status.review, none: status.none, unread: status.unread, noWebsite: status.no_website })}</p>
          <p>
            {!status.scheduling_available ? a.scheduleUnavailable : status.enabled ? a.scheduleOn : a.scheduleOff}{" "}
            {status.last_check ? format(a.lastCheck, { date: formatDate(status.last_check, locale) }) : a.noCheck}
          </p>
          <div className="flex flex-wrap gap-2">
            {status.scheduling_available && (
              <button type="button" className={status.enabled ? buttonSecondary : buttonPrimary} disabled={busy} onClick={() => toggle(!status.enabled)}>
                {status.enabled ? a.turnOff : a.turnOn}
              </button>
            )}
            <button type="button" className={buttonSecondary} disabled={busy || status.due === 0} onClick={checkNow}>
              {busy ? a.checking : format(a.checkNow, { count: status.due })}
            </button>
          </div>
        </div>
      )}
      {feedback.node}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-medium">{a.show}
          <select className={inputClass} value={filter} onChange={(e) => { setFilter(e.target.value as Filter); setLimit(pageSize); }}>
            {filters.map((f) => <option key={f} value={f}>{a.filters[f]}</option>)}
          </select>
        </label>
        <label className="block text-sm font-medium">{a.search}
          <input className={inputClass} type="search" value={query} onChange={(e) => { setQuery(e.target.value); setLimit(pageSize); }} />
        </label>
      </div>
      {rows?.length === 0 && <p className="mt-3 text-slate-600">{a.empty}</p>}
      <ul className="mt-3 divide-y divide-slate-100">
        {rows?.slice(0, limit).map((r) => <BookingRow key={`${r.id}:${r.booking_url}:${r.website}:${r.mode}`} row={r} />)}
      </ul>
      {rows && rows.length > limit && <button type="button" className={`${buttonSecondary} mt-3`} onClick={() => setLimit((n) => n + pageSize)}>{a.more}</button>}
    </section>
  );
}

const linkClass = "break-all text-teal-700 underline";

type Choice = "link" | "never" | "auto";
type Save = (choice: Choice, values?: { url?: string; website?: string }) => Promise<void>;

function useSaveBooking(row: Row, onSaved: () => void) {
  const { supabase, t } = useAdmin();
  const feedback = useFeedback(t);
  const [busy, setBusy] = useState(false);
  const save: Save = async (choice, { url, website = row.website ?? "" } = {}) => {
    feedback.clear();
    setBusy(true);
    const { error } = await supabase.rpc("admin_set_booking", { p_place: row.id, p_choice: choice, p_website: website, p_url: url ?? null });
    setBusy(false);
    if (error) return feedback.fail(error);
    onSaved();
  };
  return { save, busy, feedback };
}

function BookingEditor({ row, busy, save }: { row: Row; busy: boolean; save: Save }) {
  const { t } = useAdmin();
  const a = t.bookings.admin;
  const [website, setWebsite] = useState(row.website ?? "");
  const [link, setLink] = useState(row.booking_url ?? "");
  return (
    <div className="mt-2 grid gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-2">
      <label className="block font-medium">{a.website}<input className={inputClass} type="url" maxLength={300} value={website} onChange={(e) => setWebsite(e.target.value)} /></label>
      <label className="block font-medium">{a.link}<input className={inputClass} type="url" maxLength={600} value={link} onChange={(e) => setLink(e.target.value)} /></label>
      <p className="text-xs text-slate-600 sm:col-span-2">{a.autoHint}</p>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button type="button" className={buttonPrimary} disabled={busy || !/^https:\/\/\S+\.\S+/i.test(link.trim())} onClick={() => save("link", { url: link, website })}>{a.save}</button>
        <button type="button" className={buttonSecondary} disabled={busy} onClick={() => save("auto", { website })}>{a.auto}</button>
        <button type="button" className={buttonSecondary} disabled={busy} onClick={() => save("never", { website })}>{a.never}</button>
      </div>
    </div>
  );
}

function BookingRow({ row }: { row: Row }) {
  const { t, locale } = useAdmin();
  const a = t.bookings.admin;
  const [editing, setEditing] = useState(false);
  const { save, busy, feedback } = useSaveBooking(row, () => {
    feedback.ok(a.saved);
    setEditing(false);
  });
  const attention = needsAttention(row);

  return (
    <li className={`py-3 text-sm ${attention ? "border-l-4 border-l-alert-700 bg-alert-100 px-3" : ""}`} data-booking={row.name}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p><span className="text-base font-semibold">{row.name}</span> <span className="text-slate-600">{[row.address, row.postcode].filter(Boolean).join(", ")}</span></p>
        {attention && <a href="#bookings" onClick={() => window.scrollTo({ top: 0 })} className="font-semibold text-alert-700 underline">{a.attention.badge}</a>}
        {row.mode === "manual" && <span className="rounded bg-sea-50 px-1.5 py-0.5 text-xs font-semibold text-sea-900">{row.booking_url ? a.byHand : a.neverShown}</span>}
      </div>
      {row.booking_url && <p>{t.bookings.book}: <a className={linkClass} href={row.booking_url} target="_blank" rel="noopener noreferrer">{row.booking_url}</a></p>}
      {row.website && <p>{a.website}: <a className={linkClass} href={row.website} target="_blank" rel="noopener noreferrer">{row.website}</a></p>}
      {row.checked_at && <p className="text-slate-600">{format(a.checkedOn, { date: formatDate(row.checked_at, locale) })}{row.last_result && ` · ${a.results[row.last_result]}`}</p>}
      <button type="button" className={`${buttonSecondary} mt-2`} aria-expanded={editing} onClick={() => setEditing((v) => !v)}>{a.edit}</button>
      {editing && <BookingEditor row={row} busy={busy} save={save} />}
      {feedback.node}
    </li>
  );
}
