"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { buttonPrimary, buttonSecondary, card, formatDate, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { format } from "@/lib/i18n";

export const WELCOME_FLAG = "members.welcome";
export const WELCOME_SETTING = "members.welcome";

interface Wording {
  subject_en: string;
  body_en: string;
  subject_cy: string;
  body_cy: string;
}
interface WelcomeState {
  enabled: boolean;
  wording: Wording;
  due_total: number;
  /** `written_at` is when staff last wrote to them by hand. */
  due: { id: string; display_name: string; created_at: string; written_at: string | null }[];
  done_total: number;
  done: { id: string; display_name: string; outcome: "sent" | "skipped"; created_at: string; read: boolean }[];
}

/** The message each new member gets once: its wording, who is due it and who has had it. */
export function Welcome() {
  const { supabase, t, locale, isAdmin } = useAdmin();
  const w = t.admin.members.welcome;
  const [state, setState] = useState<WelcomeState | null>(null);
  const [draft, setDraft] = useState<Wording | null>(null);
  const [busy, setBusy] = useState(false);
  const feedback = useFeedback(t);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_welcome");
    if (error) return feedback.fail(error);
    const next = data as WelcomeState | null;
    setState(next);
    // Keeps wording that is still being written.
    setDraft((current) => current ?? next?.wording ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => { if (isAdmin) void load(); }, [load, isAdmin]);

  /** Runs one change and shows its result. The action returns what to say, or throws. */
  async function run(action: () => Promise<string>) {
    setBusy(true);
    try {
      feedback.ok(await action());
      await load();
    } catch (error) {
      feedback.fail(error);
    } finally {
      setBusy(false);
    }
  }
  async function saveWording() {
    const { data, error } = await supabase.from("site_settings").update({ value: draft }).eq("key", WELCOME_SETTING).select("key");
    if (error) throw error;
    if (!data?.length) throw new Error(t.admin.settings.adminOnlyNotice);
  }
  /** Saves the wording first, so what goes out is what is on the screen. */
  async function send() {
    await saveWording();
    const { data, error } = await supabase.rpc("admin_set_welcome", { p_enabled: true });
    if (error) throw error;
    return format(w.sentNow, { count: data as number });
  }
  async function turnOff() {
    const { error } = await supabase.rpc("admin_set_welcome", { p_enabled: false });
    if (error) throw error;
    return t.admin.common.saved;
  }
  async function skip(id: string, name: string) {
    const { error } = await supabase.rpc("admin_skip_welcome", { p_user: id });
    if (error) throw error;
    return format(w.skippedNow, { name });
  }

  if (!isAdmin) return <p className={card}>{t.admin.common.adminOnly}</p>;
  if (!state || !draft) return feedback.node ?? <p className="text-slate-600">{t.admin.common.loading}</p>;

  const field = (lang: "en" | "cy", subject: string, body: string) => (
    <fieldset className="min-w-0 space-y-3" lang={lang}>
      <label className="block text-sm font-medium">
        <span lang={locale}>{subject}</span>
        <input value={draft[`subject_${lang}`]} onChange={(e) => setDraft({ ...draft, [`subject_${lang}`]: e.target.value })}
          minLength={3} maxLength={100} required className={inputClass} />
      </label>
      <label className="block text-sm font-medium">
        <span lang={locale}>{body}</span>
        <textarea value={draft[`body_${lang}`]} onChange={(e) => setDraft({ ...draft, [`body_${lang}`]: e.target.value })}
          minLength={3} maxLength={3000} required rows={13} className={inputClass} />
      </label>
    </fieldset>
  );

  return (
    <div className="space-y-5" data-welcome={state.enabled ? "on" : "off"}>
      <form className={card} aria-labelledby="welcome-heading" onSubmit={(e) => {
        e.preventDefault();
        const button = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        void run(button?.value === "send" ? send : async () => { await saveWording(); return t.admin.common.saved; });
      }}>
        <h2 id="welcome-heading" className="text-lg font-bold text-sea-900">{w.title}</h2>
        <p className="mt-1 max-w-prose text-slate-700">{w.intro}</p>
        <p className={`mt-3 rounded-md p-2 text-sm ${state.enabled ? "bg-teal-100 text-teal-700" : "bg-alert-100 text-alert-700"}`}>
          {state.enabled ? w.on : w.off}
        </p>
        <div className="mt-4 grid gap-5 lg:grid-cols-2">
          {field("en", w.subjectEn, w.bodyEn)}
          {field("cy", w.subjectCy, w.bodyCy)}
        </div>
        <p className="mt-2 max-w-prose text-sm text-slate-600">{format(w.nameHint, { tag: "{name}" })}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {(!state.enabled || state.due_total > 0) && (
            <button value="send" className={buttonPrimary} disabled={busy}>
              {format(state.enabled ? w.send : state.due_total > 0 ? w.turnOnSend : w.turnOn, { count: state.due_total })}
            </button>
          )}
          <button value="save" className={buttonSecondary} disabled={busy}>{w.save}</button>
          {state.enabled && <button type="button" className={buttonSecondary} disabled={busy} onClick={() => void run(turnOff)}>{w.turnOff}</button>}
        </div>
        {feedback.node}
      </form>

      <section className={card} aria-labelledby="welcome-due-heading">
        <h2 id="welcome-due-heading" className="text-lg font-bold text-sea-900">{format(w.dueTitle, { count: state.due_total })}</h2>
        <p className="mt-1 max-w-prose text-sm text-slate-600">{state.due_total > 0 ? w.dueIntro : w.dueNone}</p>
        <ul className="mt-2 divide-y divide-slate-100">
          {state.due.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                <p className="break-words font-medium">{m.display_name}</p>
                <p className="text-sm text-slate-600">{format(t.admin.members.signup.joined, { date: formatDate(m.created_at, locale) })}</p>
                {m.written_at && <p className="text-sm text-alert-700">{format(w.written, { date: formatDate(m.written_at, locale) })}</p>}
              </div>
              <button type="button" className={buttonSecondary} disabled={busy} aria-label={format(w.skipFor, { name: m.display_name })}
                onClick={() => void run(() => skip(m.id, m.display_name))}>{w.skip}</button>
            </li>
          ))}
        </ul>
        {state.due_total > state.due.length && <p className="mt-2 text-sm text-slate-600">{format(w.more, { shown: state.due.length, total: state.due_total })}</p>}
      </section>

      <section className={card} aria-labelledby="welcome-done-heading">
        <h2 id="welcome-done-heading" className="text-lg font-bold text-sea-900">{format(w.doneTitle, { count: state.done_total })}</h2>
        {state.done_total === 0 && <p className="mt-1 text-sm text-slate-600">{w.doneNone}</p>}
        <ul className="mt-2 divide-y divide-slate-100">
          {state.done.map((m) => (
            <li key={m.id} className="py-2">
              <p className="break-words font-medium">{m.display_name}</p>
              <p className="text-sm text-slate-600">
                {format(m.outcome === "skipped" ? w.skipped : m.read ? w.sentRead : w.sentUnread, { date: formatDate(m.created_at, locale) })}
              </p>
            </li>
          ))}
        </ul>
        {state.done_total > state.done.length && <p className="mt-2 text-sm text-slate-600">{format(w.more, { shown: state.done.length, total: state.done_total })}</p>}
      </section>
    </div>
  );
}
