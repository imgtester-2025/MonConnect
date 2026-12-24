"use client";

import { useCallback, useEffect, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import { buttonPrimary, buttonSecondary } from "@/components/admin/ui";
import { formatDay } from "@/components/marketplace/shared";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import type { MyModeration, Strike } from "@/lib/moderation";
import { getSupabase } from "@/lib/supabase/client";

/** A member's strikes, with a way to ask a person to look again. Shows nothing to members without any. */
export function Strikes({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const m = t.moderation.member;
  const [data, setData] = useState<MyModeration | null>(null);
  const load = useCallback(async () => {
    const { data: result } = (await supabase?.rpc("my_moderation")) ?? {};
    setData((result as MyModeration | null | undefined) ?? null);
  }, [supabase]);
  useEffect(() => void load(), [load]);
  // The section arrives after the page, so a link straight to it has to be followed again.
  const shown = data !== null;
  useEffect(() => {
    if (shown && window.location.hash === "#strikes") document.getElementById("strikes")?.scrollIntoView();
  }, [shown]);

  if (!data || (data.strikes.length === 0 && !["approval_required", "banned"].includes(data.status))) return null;
  return (
    <section id="strikes" aria-labelledby="strikes-heading" className="mt-6 space-y-4 rounded-lg bg-white p-6 shadow-sm" data-strikes={data.active}>
      <h2 id="strikes-heading" className="text-xl font-bold text-sea-900">{m.title}</h2>
      {data.status === "banned" ? <Notice tone="error">{m.banned}</Notice> : data.status === "approval_required" ? <Notice tone="info">{m.approval}</Notice> : null}
      <p>
        <strong>{format(m.active, { count: data.active, ban: data.ban_at })}</strong>{" "}
        {format(m.rules, { approval: data.approval_at, ban: data.ban_at })}
      </p>
      <ul className="divide-y divide-slate-200">
        {data.strikes.map((s) => <StrikeRow key={s.id} strike={s} locale={locale} t={t} onChanged={load} />)}
      </ul>
    </section>
  );
}

function StrikeRow({ strike, locale, t, onChanged }: { strike: Strike; locale: Locale; t: Dictionary; onChanged: () => Promise<void> }) {
  const supabase = getSupabase()!;
  const m = t.moderation.member;
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reason = locale === "cy" ? strike.reason_cy : strike.reason_en;

  async function send(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const { error: failed } = await supabase.rpc("appeal_strike", { p_strike: strike.id, p_text: text });
    setBusy(false);
    if (failed) return setError(failed.message);
    setOpen(false);
    await onChanged();
  }

  return (
    <li className="space-y-2 py-4 first:pt-0 last:pb-0">
      <p className={`font-semibold ${strike.removed ? "text-slate-500" : "text-sea-900"}`}>
        {t.moderation.categories[strike.category]}: “{strike.title}”
      </p>
      <p className="text-sm text-slate-600">
        {formatDay(strike.created_at, locale)} · {strike.automatic ? m.automatic : m.byPerson}
        {strike.removed ? ` · ${m.removed}` : strike.expires_at ? ` · ${format(m.until, { date: formatDay(strike.expires_at, locale) })}` : ""}
      </p>
      {(reason || strike.matched.length > 0) && <p className="text-sm">{reason || format(m.words, { words: strike.matched.join(", ") })}</p>}
      {strike.appeal_decision === "kept" && <p className="text-sm">{m.kept}</p>}
      {strike.appeal_note && <p className="text-sm">{format(m.note, { note: strike.appeal_note })}</p>}
      {!strike.removed && strike.appealed_at && !strike.appeal_decision && <p role="status" className="text-sm font-medium text-teal-700">{m.waiting}</p>}
      {!strike.removed && !strike.appealed_at && !open && (
        <button type="button" className={buttonSecondary} onClick={() => setOpen(true)}>{m.ask}</button>
      )}
      {open && (
        <form onSubmit={send} className="space-y-2">
          <label className="block text-sm font-medium">
            {m.why}
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={2000} required minLength={3} className={inputClass} />
          </label>
          <button type="submit" className={buttonPrimary} disabled={busy || text.trim().length < 3}>{m.send}</button>
        </form>
      )}
      {error && <p role="alert" className="text-sm text-alert-700">{error}</p>}
    </li>
  );
}
