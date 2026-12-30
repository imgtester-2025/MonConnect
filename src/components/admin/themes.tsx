"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { buttonPrimary, buttonSecondary, card, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { LogoMark } from "@/components/logo";
import { refreshTheme } from "@/components/site-theme";
import { localDay } from "@/lib/events";
import { format, type Locale } from "@/lib/i18n";
import { welshMonths } from "@/lib/long-day";
import { href, withBase } from "@/lib/routes";
import { currentTheme, hasYearlyDates, isOneRun, isPlaceTheme, isThemeId, nextDates, previewParam, shiftDay, webAddress, type ThemeId, type ThemeRow } from "@/lib/themes";

const monthNames = (locale: Locale): string[] =>
  locale === "cy" ? welshMonths : Array.from({ length: 12 }, (_, m) => new Date(Date.UTC(2001, m, 1)).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" }));

/** "6 January 2027" from "2027-01-06", or "6 January" from "01-06". */
function dateText(day: string, locale: Locale): string {
  const [d, m, y] = day.split("-").reverse();
  return [Number(d), monthNames(locale)[Number(m) - 1], y].filter(Boolean).join(" ");
}

type Row = ThemeRow & { id: ThemeId };
type Change = Partial<Pick<ThemeRow, "yearly" | "start_day" | "end_day" | "shown_until" | "link_url" | "only_year">>;

export function AdminThemes() {
  const { supabase, t, locale } = useAdmin();
  const s = t.admin.themes;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const feedback = useFeedback(t);
  const today = localDay(new Date().toISOString());

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("site_themes").select("*");
    if (error) return feedback.fail(error);
    // The theme whose dates are on now or come next goes first; one with no season goes last.
    const day = localDay(new Date().toISOString());
    const from = (r: ThemeRow) => (hasYearlyDates(r) ? nextDates(r, day).from : "9999");
    setRows((data as ThemeRow[]).filter((r): r is Row => isThemeId(r.id)).sort((a, b) => from(a).localeCompare(from(b))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => void load(), [load]);

  async function run(action: PromiseLike<{ error: unknown }>) {
    setBusy(true);
    feedback.clear();
    const { error } = await action;
    if (error) feedback.fail(error);
    else {
      feedback.ok(t.admin.common.saved);
      await Promise.all([load(), refreshTheme()]);
    }
    setBusy(false);
  }
  const change = (id: ThemeId, values: Change) => run(supabase.from("site_themes").update(values).eq("id", id));

  const now = rows && currentTheme(rows, today);
  const nowRow = now && rows.find((r) => r.id === now.id);
  // Left on its yearly dates, it would come straight back.
  const inYearlyDates = !!nowRow?.yearly && nextDates(nowRow, today).from <= today;

  return (
    <div className="space-y-6">
      <section aria-labelledby="themes-heading" className={card}>
        <h2 id="themes-heading" className="text-lg font-bold text-sea-900">{s.title}</h2>
        <p className="mt-2 text-slate-700">{s.intro}</p>
        {rows && (
          <p className="mt-4 font-semibold text-sea-900" data-theme-now={now?.id ?? "usual"}>
            {now ? format(s.now, { name: s.names[now.id], date: dateText(now.until, locale) }) : s.usual}
          </p>
        )}
        {now && (
          <p className="mt-2 flex flex-wrap items-center gap-3 text-sm text-slate-600">
            <button type="button" className={buttonSecondary} disabled={busy}
              onClick={() => void change(now.id, { shown_until: null, ...(inYearlyDates ? { yearly: false } : {}) })}>
              {format(s.off, { name: s.names[now.id] })}
            </button>
            {inYearlyDates && s.offYearly}
          </p>
        )}
        {feedback.node}
      </section>

      <p className="text-sm text-slate-600">{s.overlap}</p>
      {rows && [false, true].map((places) => (
        <section key={String(places)} aria-labelledby={places ? "place-themes" : "season-themes"}>
          <h2 id={places ? "place-themes" : "season-themes"} className="text-lg font-bold text-sea-900">{places ? s.places : s.seasons}</h2>
          {places && <p className="mt-1 text-sm text-slate-600">{s.placesHint}</p>}
          <ul className="mt-4 grid gap-6 md:grid-cols-2 xl:grid-cols-3">
            {rows.filter((row) => isPlaceTheme(row.id) === places).map((row) => (
              <ThemeCard key={`${row.id} ${row.start_day} ${row.end_day}`} row={row} today={today} showing={now?.id === row.id} busy={busy} change={change}
                show={(until) => run(supabase.rpc("admin_show_theme", { p_theme: row.id, p_until: until }))} fail={feedback.fail} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function ThemeCard({ row, today, showing, busy, change, show, fail }: {
  row: Row; today: string; showing: boolean; busy: boolean;
  change: (id: ThemeId, values: Change) => Promise<void>; show: (until: string) => Promise<void>; fail: (error: unknown) => void;
}) {
  const { t, locale } = useAdmin();
  const s = t.admin.themes;
  const name = s.names[row.id];
  const next = hasYearlyDates(row) ? nextDates(row, today) : null;
  const oneRun = isOneRun(row.id);
  const nextYear = next && Number(next.from.slice(0, 4));
  // A one-off run that has finished counts as off, so switching it on again books the next one.
  const scheduled = row.yearly && (!row.only_year || row.only_year === nextYear);
  const [until, setUntil] = useState(row.shown_until ?? (next && next.from <= today ? next.to : shiftDay(today, 14)));
  const [start, setStart] = useState(row.start_day);
  const [end, setEnd] = useState(row.end_day);
  const [link, setLink] = useState(row.link_url ?? "");
  const between = (from: string, to: string) => format(s.dates, { from: dateText(from, locale), to: dateText(to, locale) });

  return (
    <li className={`${card} flex flex-col gap-4`} data-theme-card={row.id}>
      <div data-theme={row.id} aria-hidden="true" className="overflow-hidden rounded-lg bg-sea-50">
        <div className="flex items-center gap-2 bg-sea-900 px-3 py-2 font-display font-semibold text-white">
          <span className="relative"><LogoMark className="h-8 w-8" /><span className="season-badge" /></span>
          {t.meta.siteName}
          <span className="ml-auto h-4 w-10 rounded-full bg-sun-400" />
        </div>
        <div className="relative h-32">
          <span className="season-garland !h-8" />
          <span className="season-scene !h-20" />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-lg font-bold text-sea-900">{name}</h3>
        {showing && <span className="rounded-full bg-teal-100 px-2.5 py-0.5 text-sm font-semibold text-teal-700">{s.showing}</span>}
        <a className="ml-auto text-sm font-semibold text-teal-700 underline" target="_blank" rel="noopener"
          href={`${withBase(href(locale))}?${previewParam}=${row.id}`} aria-label={format(s.openFor, { name })}>{s.open}</a>
      </div>

      {next && <label className="flex items-start gap-3">
        <input type="checkbox" role="switch" checked={scheduled} disabled={busy} className="mt-0.5 h-5 w-5 shrink-0"
          aria-label={format(oneRun ? s.onceFor : s.yearlyFor, { name })}
          onChange={() => void change(row.id, { yearly: !scheduled, ...(oneRun ? { only_year: scheduled ? null : nextYear } : {}) })} />
        <span>
          {oneRun ? format(s.once, { dates: between(next.from, next.to) }) : format(s.yearly, { dates: row.start_day && row.end_day ? between(row.start_day, row.end_day) : name })}
          {!row.start_day && <span className="block text-sm text-slate-600">{format(s.easterDates, { dates: between(next.from, next.to) })}</span>}
        </span>
      </label>}

      {start && end && (
        <details>
          <summary className="cursor-pointer text-sm font-semibold text-teal-700">{s.changeDates}</summary>
          <div className="mt-2 flex flex-wrap items-end gap-3">
            <DayField legend={s.first} value={start} onChange={setStart} />
            <DayField legend={s.last} value={end} onChange={setEnd} />
            <button type="button" className={buttonSecondary} disabled={busy || (start === row.start_day && end === row.end_day)}
              onClick={() => void change(row.id, { start_day: start, end_day: end })}>{s.saveDates}</button>
          </div>
        </details>
      )}

      {row.id === "monuts" && (
        <form className="flex flex-wrap items-end gap-x-2 gap-y-1"
          onSubmit={(e) => {
            e.preventDefault();
            const address = link.trim() ? webAddress(link) : null;
            if (link.trim() && !address) return fail(s.badLink);
            setLink(address ?? "");
            void change(row.id, { link_url: address });
          }}>
          <label className="min-w-0 flex-1 text-sm">
            <span className="font-medium">{s.link}</span>
            <input type="text" inputMode="url" autoCapitalize="none" value={link} maxLength={300} onChange={(e) => setLink(e.target.value)} className={inputClass} aria-describedby="theme-link-hint" />
          </label>
          <button type="submit" className={buttonSecondary + " mb-0.5"} disabled={busy || link.trim() === (row.link_url ?? "")} aria-label={s.saveLink}>{s.save}</button>
          <p id="theme-link-hint" className="w-full text-sm text-slate-600">{s.linkHint}</p>
        </form>
      )}

      <form className="mt-auto flex items-end gap-2 border-t border-slate-100 pt-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!until || until < today) return fail(s.pickDate);
          void show(until);
        }}>
        <label className="min-w-0 flex-1 text-sm">
          <span className="font-medium">{s.until}</span>
          <input type="date" value={until} min={today} onChange={(e) => setUntil(e.target.value)} className={inputClass} />
        </label>
        <button type="submit" className={buttonPrimary + " mb-0.5"} disabled={busy} aria-label={format(s.showFor, { name })}>{s.show}</button>
      </form>
    </li>
  );
}

/** A day and month that come round every year. */
function DayField({ legend, value, onChange }: { legend: string; value: string; onChange: (value: string) => void }) {
  const { t, locale } = useAdmin();
  const s = t.admin.themes;
  const [month, day] = value.split("-").map(Number);
  // 29 February is left out, so the date exists every year.
  const daysIn = (m: number) => new Date(Date.UTC(2001, m, 0)).getUTCDate();
  const set = (m: number, d: number) => onChange([m, Math.min(d, daysIn(m))].map((n) => String(n).padStart(2, "0")).join("-"));
  const select = "rounded border border-slate-300 bg-white px-2 py-1.5 text-sm";
  return (
    <fieldset>
      <legend className="text-sm font-medium">{legend}</legend>
      <div className="mt-1 flex gap-1">
        <select aria-label={`${legend}: ${s.day}`} value={day} onChange={(e) => set(month, Number(e.target.value))} className={select}>
          {Array.from({ length: daysIn(month) }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
        </select>
        <select aria-label={`${legend}: ${s.month}`} value={month} onChange={(e) => set(Number(e.target.value), day)} className={select}>
          {monthNames(locale).map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
        </select>
      </div>
    </fieldset>
  );
}
