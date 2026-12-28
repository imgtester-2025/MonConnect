"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { AdminTools } from "@/components/admin/admin-tools";
import { buttonPrimary, buttonSecondary, card, formatDate, useFeedback } from "@/components/admin/ui";
import { captchaEnabled } from "@/components/auth/captcha";
import { inputClass } from "@/components/auth/field";
import type { Outcome } from "@/components/feedback/you-said";
import { format, getDictionary } from "@/lib/i18n";
import type { FeedbackKind } from "../../../supabase/functions/_shared/feedback";

interface Message {
  id: string;
  kind: FeedbackKind;
  message: string;
  name: string | null;
  email: string | null;
  locale: "en" | "cy";
  status: "new" | "done";
  created_at: string;
}
type Draft = Omit<Outcome, "id" | "said_cy" | "did_cy"> & { id: string | null; said_cy: string; did_cy: string };

const PAGE = 50;
const SAID_MAX = 300;
const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/London" }).format(new Date());
const emptyDraft = (said = ""): Draft => ({ id: null, said_en: said, did_en: "", said_cy: "", did_cy: "", done_on: today(), published: true });

export function AdminFeedback() {
  const { t, isAdmin } = useAdmin();
  const [draft, setDraft] = useState<Draft>(() => emptyDraft());
  if (!isAdmin) return <p className={card}>{t.admin.common.adminOnly}</p>;
  // The draft lives here, so a message can start an entry on the other tab.
  const start = (m: Message) => {
    setDraft({ ...emptyDraft(), ...(m.locale === "cy" ? { said_cy: m.message.slice(0, SAID_MAX) } : { said_en: m.message.slice(0, SAID_MAX) }) });
    window.location.hash = "said";
    window.scrollTo({ top: 0 });
  };
  return <AdminTools section="feedback" panels={{ inbox: <Inbox onUse={start} />, said: <Said draft={draft} setDraft={setDraft} /> }} />;
}

/** Says whether the form is open to visitors and, if not, which half of the bot check is missing. */
function FormStatus() {
  const { supabase, t } = useAdmin();
  const a = t.admin.feedback;
  const [service, setService] = useState<"ready" | "noSecret" | "unreachable" | null>(null);
  useEffect(() => {
    supabase.functions.invoke("feedback", { body: { action: "status" } })
      .then(({ data, error }) => setService(error ? "unreachable" : data?.configured ? "ready" : "noSecret"));
  }, [supabase]);
  if (!service) return null;
  const missing = [...(service === "ready" ? [] : [a[service]]), ...(captchaEnabled ? [] : [a.noSiteKey])];
  return (
    <div className={`rounded-md p-3 text-sm ${missing.length ? "bg-alert-100 text-alert-700" : "bg-teal-100 text-teal-700"}`} data-feedback-form={missing.length ? "closed" : "open"}>
      <p className="font-semibold">{missing.length ? a.formClosed : a.formOpen}</p>
      {missing.length > 0 && <ul className="mt-1 list-disc space-y-1 pl-5">{missing.map((m) => <li key={m} className="break-words">{m}</li>)}</ul>}
    </div>
  );
}

function Inbox({ onUse }: { onUse: (m: Message) => void }) {
  const { supabase, t, locale } = useAdmin();
  const a = t.admin.feedback;
  const [show, setShow] = useState<Message["status"]>("new");
  const [list, setList] = useState<{ rows: Message[]; total: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const feedback = useFeedback(t);

  const load = useCallback(async () => {
    const { data, error, count } = await supabase.from("feedback").select("id, kind, message, name, email, locale, status, created_at", { count: "exact" })
      .eq("status", show).order("created_at", { ascending: false }).limit(PAGE);
    if (error) return feedback.fail(error);
    const rows = (data ?? []) as Message[];
    setList({ rows, total: count ?? rows.length });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, show]);
  useEffect(() => void load(), [load]);

  async function run(change: PromiseLike<{ error: unknown }>, done: string) {
    setBusy(true);
    const { error } = await change;
    setBusy(false);
    if (error) return feedback.fail(error);
    feedback.ok(done);
    await load();
  }
  const move = (m: Message) =>
    run(supabase.from("feedback").update({ status: m.status === "new" ? "done" : "new" }).eq("id", m.id), m.status === "new" ? a.markedDone : a.markedNew);
  const remove = (m: Message) => {
    if (window.confirm(a.deleteConfirm)) void run(supabase.from("feedback").delete().eq("id", m.id), a.deleted);
  };

  return (
    <>
      <FormStatus />
      <section className={card} aria-labelledby="feedback-inbox">
        <h2 id="feedback-inbox" className="text-lg font-bold text-sea-900">{a.inboxTitle}</h2>
        <p className="mt-1 max-w-prose text-sm text-slate-600">{a.inboxIntro}</p>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label={a.show}>
          {(["new", "done"] as const).map((s) => (
            <button key={s} type="button" aria-pressed={show === s} onClick={() => { setList(null); setShow(s); }}
              className={`${buttonSecondary} aria-pressed:border-sea-900 aria-pressed:bg-sea-900 aria-pressed:text-white`}>{a.statuses[s]}</button>
          ))}
        </div>
        {feedback.node}
        {list?.total === 0 && <p className="mt-3 text-slate-600">{a.none[show]}</p>}
        <ul className="mt-2 divide-y divide-slate-200">
          {list?.rows.map((m) => (
            <li key={m.id} className="py-4" data-feedback-message={m.kind}>
              <p className="text-sm text-slate-600"><span className="font-semibold text-sea-900">{t.feedback.kinds[m.kind]}</span> · {formatDate(m.created_at, locale)}</p>
              <p className="mt-1 max-w-prose whitespace-pre-wrap break-words" lang={m.locale}>{m.message}</p>
              <p className="mt-2 break-words text-sm text-slate-600">
                {[m.name, m.email].filter(Boolean).join(" · ") || a.anonymous}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {m.email && (
                  <a className={buttonPrimary} href={`mailto:${encodeURIComponent(m.email)}?subject=${encodeURIComponent(getDictionary(m.locale).admin.feedback.replySubject)}`}>{a.reply}</a>
                )}
                <button type="button" className={buttonSecondary} disabled={busy} onClick={() => void move(m)}>{m.status === "new" ? a.markDone : a.markNew}</button>
                <button type="button" className={buttonSecondary} onClick={() => onUse(m)}>{a.use}</button>
                <button type="button" className={buttonSecondary} disabled={busy} onClick={() => remove(m)}>{a.delete}</button>
              </div>
            </li>
          ))}
        </ul>
        {list && list.total > list.rows.length && <p className="mt-2 text-sm text-slate-600">{format(a.more, { shown: list.rows.length, total: list.total })}</p>}
      </section>
    </>
  );
}

function Said({ draft, setDraft }: { draft: Draft; setDraft: (d: Draft) => void }) {
  const { supabase, t, locale } = useAdmin();
  const a = t.admin.feedback;
  const [rows, setRows] = useState<Outcome[] | null>(null);
  const [busy, setBusy] = useState(false);
  const feedback = useFeedback(t);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("feedback_outcomes").select("id, said_en, did_en, said_cy, did_cy, done_on, published").order("done_on", { ascending: false });
    if (error) return feedback.fail(error);
    setRows(data as Outcome[]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => void load(), [load]);

  async function run(change: PromiseLike<{ error: unknown }>, done: string) {
    setBusy(true);
    const { error } = await change;
    setBusy(false);
    if (error) { feedback.fail(error); return false; }
    feedback.ok(done);
    await load();
    return true;
  }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    const { id, ...rest } = draft;
    const said_cy = rest.said_cy.trim() || null, did_cy = rest.did_cy.trim() || null;
    if (!said_cy !== !did_cy) return feedback.fail(new Error(a.bothWelsh));
    const row = { ...rest, said_cy, did_cy };
    const table = supabase.from("feedback_outcomes");
    if (await run(id ? table.update(row).eq("id", id) : table.insert(row), t.admin.common.saved)) setDraft(emptyDraft());
  }
  const edit = (r: Outcome) => {
    setDraft({ ...r, said_cy: r.said_cy ?? "", did_cy: r.did_cy ?? "" });
    window.scrollTo({ top: 0 });
  };
  const remove = (r: Outcome) => {
    if (!window.confirm(a.deleteConfirm)) return;
    if (draft.id === r.id) setDraft(emptyDraft());
    void run(supabase.from("feedback_outcomes").delete().eq("id", r.id), a.deleted);
  };
  const box = (key: "said_en" | "did_en" | "said_cy" | "did_cy", label: string) => (
    <label className="block text-sm font-medium">
      {label}
      <textarea value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} lang={key.slice(-2)} rows={3}
        required={key.endsWith("_en")} minLength={3} maxLength={key.startsWith("said") ? SAID_MAX : 600} className={inputClass} />
    </label>
  );

  return (
    <>
      <form onSubmit={save} className={card} aria-labelledby="said-form">
        <h2 id="said-form" className="text-lg font-bold text-sea-900">{draft.id ? a.editEntry : a.addEntry}</h2>
        <p className="mt-1 max-w-prose text-sm text-slate-600">{a.saidIntro}</p>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div className="space-y-3">{box("said_en", a.saidEn)}{box("did_en", a.didEn)}</div>
          <div className="space-y-3">{box("said_cy", a.saidCy)}{box("did_cy", a.didCy)}</div>
        </div>
        <p className="mt-2 text-sm text-slate-600">{a.welshHint}</p>
        <div className="mt-4 flex flex-wrap items-end gap-4">
          <label className="block text-sm font-medium">{a.doneOn}
            <input type="date" required value={draft.done_on} onChange={(e) => setDraft({ ...draft, done_on: e.target.value })} className={inputClass} />
          </label>
          <label className="flex min-h-11 items-center gap-2 font-medium">
            <input type="checkbox" checked={draft.published} onChange={(e) => setDraft({ ...draft, published: e.target.checked })} />{a.publish}
          </label>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button className={buttonPrimary} disabled={busy}>{t.admin.common.save}</button>
          {(draft.id || draft.said_en || draft.said_cy) && <button type="button" className={buttonSecondary} onClick={() => setDraft(emptyDraft())}>{a.clear}</button>}
        </div>
        {feedback.node}
      </form>
      <section className={card} aria-labelledby="said-list">
        <h2 id="said-list" className="text-lg font-bold text-sea-900">{t.feedback.saidTitle}</h2>
        {rows?.length === 0 && <p className="mt-1 text-slate-600">{a.saidNone}</p>}
        <ul className="mt-2 divide-y divide-slate-200">
          {rows?.map((r) => (
            <li key={r.id} className="py-3">
              <p className="break-words"><span className="font-semibold">{t.feedback.said}:</span> <span lang="en">{r.said_en}</span></p>
              <p className="mt-1 break-words"><span className="font-semibold">{t.feedback.did}:</span> <span lang="en">{r.did_en}</span></p>
              <p className="mt-1 text-sm text-slate-600">
                {[new Intl.DateTimeFormat(locale === "cy" ? ["cy-GB", "en-GB"] : "en-GB", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(r.done_on)), r.published ? a.live : a.hidden, ...(r.said_cy ? [] : [a.noWelsh])].join(" · ")}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className={buttonSecondary} onClick={() => edit(r)}>{a.edit}</button>
                <button type="button" className={buttonSecondary} disabled={busy} onClick={() => remove(r)}>{a.delete}</button>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
