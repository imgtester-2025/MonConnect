"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { buttonPrimary, buttonSecondary, card, formatDate, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { businessHref } from "@/components/business/shared";
import { localName, type Named } from "@/components/marketplace/shared";
import { errorText, isValidReason } from "@/lib/admin/access";
import { publicEnv } from "@/lib/env";
import { format, type Locale } from "@/lib/i18n";
import { byLabel, byName } from "@/lib/sort";

const views = ["ready", "changed", "gone", "held", "listed", "left_out", "removed"] as const;
type View = (typeof views)[number];
type Hold = "person" | "home" | "not_business" | "off_island" | "category" | "no_place" | "gone" | "by_hand";
interface Shown {
  name: string;
  website: string | null;
  address: string | null;
  category_id: string | null;
}
interface Row extends Shown {
  id: string;
  source: "openstreetmap" | "fsa" | "manual";
  hold: Hold | null;
  slug: string | null;
  locality: Named | null;
  now: Shown | null;
}
interface Data {
  counts: Record<View, number>;
  schedule: { available: boolean; enabled: boolean; days: number; last_check: string | null; problems: string | null };
  requests: { id: string; reason: "owner" | "closed" | "wrong"; hidden: boolean; created_at: string; name: string; slug: string | null }[];
  total: number;
  rows: Row[];
}
export interface ListingCategory extends Named {
  id: string;
}

const pageSize = 25;
const functionUrl = () => `${(publicEnv.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "")}/functions/v1/import-prospects`;
const link = "font-semibold text-teal-700 underline";

/** Local businesses found in open data, waiting for the administrator's OK before they show in the directory. */
export function AdminListings({ categories, onChanged }: { categories: ListingCategory[]; onChanged: () => void }) {
  const { supabase, t, locale } = useAdmin();
  const a = t.listings.admin;
  const feedback = useFeedback(t);
  const [view, setView] = useState<View>("ready");
  const [category, setCategory] = useState("");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<Data | null>(null);
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<"check" | "act" | null>(null);

  const load = useCallback(async () => {
    const { data: found, error } = await supabase.rpc("admin_listings", { p_view: view, p_category: category || null, p_limit: pageSize, p_offset: page * pageSize });
    if (error) return feedback.fail(error);
    const next = found as Data | null;
    // The last page has just been dealt with.
    if (next && !next.rows.length && next.total > 0 && page > 0) return setPage(0);
    setData(next);
    setUnticked(new Set());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, view, category, page]);
  useEffect(() => void load(), [load]);

  /** Runs one database action, then shows the lists as they now are. */
  async function act(name: string, args: Record<string, unknown>, done: string | ((result: unknown) => string) = a.requestDone) {
    setBusy("act");
    feedback.clear();
    const { data: result, error } = await supabase.rpc(name, args);
    setBusy(null);
    if (error) return feedback.fail(error);
    feedback.ok(typeof done === "string" ? done : done(result));
    await load();
    onChanged();
  }

  async function check() {
    setBusy("check");
    feedback.clear();
    const { data: result, error } = await supabase.functions.invoke("import-prospects", { body: {} });
    setBusy(null);
    if (error) {
      const status = (error as { context?: { status?: number } }).context?.status;
      feedback.fail(new Error(status === 404 || status === undefined ? t.admin.prospects.importUnavailable : errorText(error)));
    } else {
      feedback.ok(format(a.checked, { ready: (result as { ready: number }).ready }));
    }
    await load();
    onChanged();
  }

  if (!data) return feedback.node ?? <p className="text-slate-600">{t.admin.common.loading}</p>;
  const { schedule: s, rows } = data;
  const add = rows.filter((r) => !unticked.has(r.id)).map((r) => r.id);
  const leave = rows.filter((r) => unticked.has(r.id)).map((r) => r.id);
  const saveLabel = !leave.length ? format(a.save, { add: add.length }) : !add.length ? format(a.leaveOnly, { leave: leave.length })
    : format(a.saveBoth, { add: add.length, leave: leave.length });
  const kind = (id: string | null) => localName(categories.find((c) => c.id === id) ?? null, locale);

  return (
    <section className={card} aria-labelledby="listings-heading" data-admin-listings>
      <h2 id="listings-heading" className="text-lg font-bold text-sea-900">{a.title}</h2>
      <p className="mt-2 max-w-prose text-sm text-slate-700">{a.intro}</p>
      <p className="mt-2 text-sm text-slate-700">
        {!s.available ? a.scheduleNone : s.enabled ? format(a.scheduleOn, { days: s.days }) : a.scheduleOff}{" "}
        {s.last_check ? format(a.lastCheck, { date: formatDate(s.last_check, locale) }) : a.neverChecked}
      </p>
      {s.problems && <p className="mt-2 rounded-md bg-sun-300/40 p-2 text-sm [overflow-wrap:anywhere]">{format(a.problems, { problems: s.problems })}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={buttonSecondary} disabled={busy !== null} onClick={() => void check()}>{busy === "check" ? a.checking : a.check}</button>
        {s.available && (
          <button type="button" className={buttonSecondary} disabled={busy !== null}
            onClick={() => void act("admin_set_prospect_feed", { p_enabled: !s.enabled, p_function_url: s.enabled ? null : functionUrl() })}>
            {s.enabled ? a.turnOff : a.turnOn}
          </button>
        )}
      </div>

      {data.requests.length > 0 && (
        <div className="mt-5 rounded-md bg-sand-100 p-3" data-listing-requests>
          <h3 className="font-bold text-sea-900">{a.requestsTitle}</h3>
          <ul className="mt-1 divide-y divide-slate-200">
            {data.requests.map((q) => (
              <li key={q.id} className="space-y-2 py-3 text-sm">
                <p className="font-semibold">{q.hidden || !q.slug ? q.name : <Link className={link} href={businessHref(locale as Locale, q.slug)}>{q.name}</Link>}</p>
                <p>{a.request[q.reason]} · {formatDate(q.created_at, locale)}. {q.hidden ? a.requestHidden : a.requestShown}</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={buttonPrimary} disabled={busy !== null} onClick={() => void act("admin_decide_listing_request", { p_request: q.id, p_take_down: true })}>{a.agree}</button>
                  <button type="button" className={buttonSecondary} disabled={busy !== null} onClick={() => void act("admin_decide_listing_request", { p_request: q.id, p_take_down: false })}>{q.hidden ? a.putBack : a.keep}</button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium">
          {a.show}
          <select value={view} onChange={(e) => { setView(e.target.value as View); setPage(0); }} className={inputClass}>
            {views.map((v) => <option key={v} value={v}>{a.views[v]} ({data.counts[v]})</option>)}
          </select>
        </label>
        <label className="text-sm font-medium">
          {a.kind}
          <select value={category} onChange={(e) => { setCategory(e.target.value); setPage(0); }} className={inputClass}>
            <option value="">{a.anyCategory}</option>
            {byName(categories, locale).map((c) => <option key={c.id} value={c.id}>{localName(c, locale)}</option>)}
          </select>
        </label>
      </div>
      <p className="mt-3 max-w-prose text-sm text-slate-700">{a.help[view]}</p>

      {rows.length === 0 ? <p className="mt-3 text-slate-600">{a.empty}</p> : (
        <>
          <p className="mt-3 text-sm text-slate-600">{format(a.showing, { from: page * pageSize + 1, to: page * pageSize + rows.length, count: data.total })}</p>
          <ul className="mt-1 divide-y divide-slate-200">
            {rows.map((r) => (
              <li key={r.id} className="py-3 text-sm" data-listing={r.id}>
                {view === "ready" ? (
                  <label className="flex cursor-pointer items-start gap-3">
                    <input type="checkbox" className="mt-0.5 h-6 w-6 shrink-0" checked={!unticked.has(r.id)} aria-label={format(a.tick, { name: r.name })}
                      onChange={() => {
                        const next = new Set(unticked);
                        if (!next.delete(r.id)) next.add(r.id);
                        setUnticked(next);
                      }} />
                    <Details row={r} kind={kind(r.category_id)} />
                  </label>
                ) : (
                  <div className="space-y-2">
                    {view === "changed" && r.now ? (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div><p className="font-medium text-slate-600">{a.before}</p><Details row={{ ...r, ...r.now }} kind={kind(r.now.category_id)} /></div>
                        <div><p className="font-medium text-slate-600">{a.after}</p><Details row={r} kind={kind(r.category_id)} /></div>
                      </div>
                    ) : <Details row={r} kind={kind(r.category_id)} />}
                    <Actions row={r} view={view} busy={busy !== null} act={act} />
                  </div>
                )}
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            {view === "ready" && (
              <button type="button" className={`${buttonPrimary} min-h-11`} disabled={busy !== null}
                onClick={() => void act("admin_decide_listings", { p_add: add, p_leave: leave }, (r) => {
                  const done = r as { added: number; left_out: number };
                  return format(a.saved, { added: done.added, left: done.left_out });
                })}>
                {saveLabel}
              </button>
            )}
            {page > 0 && <button type="button" className={buttonSecondary} onClick={() => setPage(page - 1)}>{t.admin.common.previous}</button>}
            {(page + 1) * pageSize < data.total && <button type="button" className={buttonSecondary} onClick={() => setPage(page + 1)}>{t.admin.common.next}</button>}
          </div>
        </>
      )}
      {feedback.node}
    </section>
  );
}

function Details({ row, kind }: { row: Row; kind: string }) {
  const { t, locale } = useAdmin();
  return (
    <div className="min-w-0">
      <p className="font-semibold text-sea-900">{row.name}</p>
      <p className="text-slate-600">{[kind, row.locality && localName(row.locality, locale), t.admin.prospects.source[row.source]].filter(Boolean).join(" · ")}</p>
      {row.address && <p className="text-slate-600">{row.address}</p>}
      {row.website && <p><a className="break-all text-teal-700 underline" href={row.website} target="_blank" rel="noopener noreferrer nofollow">{row.website.replace(/^https:\/\//, "")}</a></p>}
      {row.hold && <p className="font-medium text-alert-700">{t.listings.admin.holds[row.hold]}</p>}
    </div>
  );
}

function Actions({ row, view, busy, act }: {
  row: Row; view: Exclude<View, "ready">; busy: boolean; act: (name: string, args: Record<string, unknown>) => Promise<void>;
}) {
  const { t, locale } = useAdmin();
  const a = t.listings.admin;
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [why, setWhy] = useState<"owner" | "closed" | "other">(view === "gone" ? "closed" : "owner");
  const button = (label: string, name: string, args: Record<string, unknown> = {}) => (
    <button type="button" className={buttonSecondary} disabled={busy} onClick={() => void act(name, { p_prospect: row.id, ...args })}>{label}</button>
  );

  if (view === "left_out" || view === "removed") return button(a.offerAgain, "admin_reconsider_listing");
  if (view === "held") {
    if (!open) return <button type="button" className={buttonSecondary} onClick={() => setOpen(true)}>{a.addOne}</button>;
    return (
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void act("admin_list_held", { p_prospect: row.id, p_reason: reason }); }}>
        <label className="min-w-[min(16rem,100%)] flex-1 font-medium">
          {a.addReason}
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} className={inputClass} />
        </label>
        <button type="submit" className={buttonPrimary} disabled={busy || !isValidReason(reason)}>{a.addOne}</button>
      </form>
    );
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {view === "changed" && button(a.useNew, "admin_listing_change", { p_apply: true })}
        {view === "changed" && button(a.keepOld, "admin_listing_change", { p_apply: false })}
        {view === "gone" && button(a.stillOpen, "admin_listing_still_open")}
        {row.slug && <Link className={link} href={businessHref(locale as Locale, row.slug)}>{a.view}</Link>}
        {!open && <button type="button" className={buttonSecondary} onClick={() => setOpen(true)}>{a.takeDown}</button>}
      </div>
      {open && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="font-medium">
            {a.takeDownWhy}
            <select value={why} onChange={(e) => setWhy(e.target.value as typeof why)} className={inputClass}>
              {byLabel(["owner", "closed", "other"] as const, (k) => a.reasons[k], locale).map((k) => <option key={k} value={k}>{a.reasons[k]}</option>)}
            </select>
          </label>
          {button(a.takeDown, "admin_take_down_listing", { p_reason: why })}
        </div>
      )}
    </div>
  );
}
