"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import type { SignupHold } from "@/components/admin/signups";
import { buttonPrimary, buttonSecondary, card, formatDate, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { DemoBadge } from "@/components/marketplace/shared";
import { announceMessagesChanged } from "@/components/messages/use-unread";
import type { MemberStatus } from "@/lib/auth/permissions";
import { format } from "@/lib/i18n";

interface StaffThreadRow {
  id: string;
  subject: string;
  status: "open" | "closed";
  last_message_at: string;
  origin: "genuine" | "demo";
  started_by_staff: boolean;
  member_id: string;
  member_name: string;
  unread: boolean;
}

interface StaffThread {
  id: string;
  subject: string;
  status: "open" | "closed";
  origin: "genuine" | "demo";
  member_id: string;
  member_name: string;
  member_status: MemberStatus;
  member_signup: SignupHold | null;
  messages: { id: string; from_staff: boolean; body: string; created_at: string; sender_name: string | null }[];
}

type Filter = "open" | "closed" | "all";

/** Admin → Messages: the team inbox for conversations with members. */
export function AdminMessages() {
  const { supabase, t, locale } = useAdmin();
  const s = t.support.admin;
  const [filter, setFilter] = useState<Filter>("open");
  const [rows, setRows] = useState<StaffThreadRow[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const feedback = useFeedback(t);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_support_threads", { p_status: filter, p_limit: 100 });
    if (error) feedback.fail(error);
    setRows((data ?? []) as StaffThreadRow[]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, filter]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-4" data-admin-messages>
      <p className={`max-w-prose text-sm text-slate-600 ${selected ? "max-lg:hidden" : ""}`}>{s.intro}</p>
      <div className={`flex flex-wrap gap-2 ${selected ? "max-lg:hidden" : ""}`} role="group" aria-label={t.admin.nav.messages}>
        {(["open", "closed", "all"] as const).map((f) => (
          <button key={f} type="button" aria-pressed={filter === f} onClick={() => { setFilter(f); setSelected(null); }}
            className={filter === f ? buttonPrimary : buttonSecondary}>{s[f]}</button>
        ))}
      </div>
      {feedback.node}
      <div className="grid gap-4 lg:grid-cols-[22rem_1fr]">
        {/* On a phone, one thing at a time: the list, or the conversation. */}
        <div className={selected ? "max-lg:hidden" : ""}>
          {rows === null ? <p className="text-slate-600">{t.admin.common.loading}</p> : rows.length === 0 ? (
            <p className="text-slate-600">{s.empty}</p>
          ) : (
            <ul className="divide-y divide-slate-200 overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
              {rows.map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => setSelected(r.id)} aria-current={r.id === selected ? "true" : undefined}
                    className={`block w-full p-3 text-left hover:bg-sand-100 ${r.id === selected ? "bg-teal-50" : ""}`} data-admin-thread={r.id}>
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sea-900">{r.member_name}</span>
                      {r.unread && <span className="rounded-full bg-coral-500 px-2 text-xs font-bold leading-5 text-white">{s.unread}</span>}
                    </span>
                    <span className="block truncate text-sm text-slate-700">{r.subject} {r.origin === "demo" && <DemoBadge t={t} />}</span>
                    <span className="block text-xs text-slate-500">
                      {formatDate(r.last_message_at, locale)}{r.started_by_staff ? ` · ${s.startedByTeam}` : ""}{r.status === "closed" ? ` · ${s.closed}` : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {selected ? (
          <div>
            <button type="button" className={`${buttonSecondary} mb-3 lg:hidden`} onClick={() => setSelected(null)}>{t.support.back}</button>
            <StaffThreadView key={selected} id={selected} onChanged={load} />
          </div>
        ) : (
          <p className={`${card} text-slate-600 max-lg:hidden`}>{s.choose}</p>
        )}
      </div>
    </div>
  );
}

function StaffThreadView({ id, onChanged }: { id: string; onChanged: () => void }) {
  const { supabase, t, locale } = useAdmin();
  const s = t.support.admin;
  const [thread, setThread] = useState<StaffThread | null>(null);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const feedback = useFeedback(t);
  const end = useRef<HTMLLIElement>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_support_thread", { p_thread: id });
    if (error) return feedback.fail(error);
    setThread(data as StaffThread);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, id]);

  useEffect(() => {
    void load().then(async () => {
      await supabase.rpc("support_mark_read", { p_thread: id });
      announceMessagesChanged();
      onChanged();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [thread]);

  async function reply() {
    setBusy(true);
    const { error } = await supabase.rpc("support_reply", { p_thread: id, p_body: body });
    setBusy(false);
    if (error) return feedback.fail(error);
    setBody("");
    await load();
    onChanged();
  }

  async function setStatus(status: "open" | "closed") {
    const { error } = await supabase.rpc("admin_support_set_status", { p_thread: id, p_status: status });
    if (error) return feedback.fail(error);
    await load();
    onChanged();
  }

  if (!thread) return <p className="text-slate-600">{t.admin.common.loading}{feedback.node}</p>;
  return (
    <section className={`${card} flex flex-col`} aria-labelledby="staff-thread-heading" data-admin-thread-view>
      <h2 id="staff-thread-heading" className="text-lg font-bold text-sea-900">{thread.subject} {thread.origin === "demo" && <DemoBadge t={t} />}</h2>
      <p className="text-sm text-slate-600">
        {format(s.member, { name: thread.member_name })} · {format(s.memberStatus, { status: thread.member_signup ? t.admin.members.signup.states[thread.member_signup] : t.admin.members.statuses[thread.member_status] })}
      </p>
      <ol className="mt-4 max-h-[28rem] space-y-3 overflow-y-auto" aria-live="polite">
        {thread.messages.map((m) => (
          <li key={m.id} className={`max-w-[85%] ${m.from_staff ? "ml-auto text-right" : ""}`}>
            <p className={`inline-block whitespace-pre-wrap rounded-lg px-3 py-2 text-left ${m.from_staff ? "bg-teal-600 text-white" : "bg-slate-100 text-slate-900"}`}>{m.body}</p>
            <p className="mt-0.5 text-xs text-slate-500">
              {m.from_staff ? format(s.staffName, { name: m.sender_name ?? t.support.team }) : thread.member_name} · {formatDate(m.created_at, locale)}
            </p>
          </li>
        ))}
        <li ref={end} aria-hidden="true" />
      </ol>
      <form className="mt-4 space-y-2 border-t border-slate-200 pt-4" onSubmit={(e) => { e.preventDefault(); void reply(); }}>
        <label className="block text-sm font-medium" htmlFor="staff-reply">{s.reply}</label>
        <textarea id="staff-reply" value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} rows={4} className={inputClass} />
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={buttonPrimary} disabled={busy || !body.trim()}>{s.send}</button>
          {thread.status === "open" ? (
            <button type="button" className={buttonSecondary} onClick={() => void setStatus("closed")}>{s.close}</button>
          ) : (
            <button type="button" className={buttonSecondary} onClick={() => void setStatus("open")}>{s.reopen}</button>
          )}
        </div>
      </form>
      {feedback.node}
    </section>
  );
}

/** In Admin → Members: start a conversation with a member. */
export function MessageMember({ memberId }: { memberId: string }) {
  const { supabase, t } = useAdmin();
  const s = t.support;
  const [open, setOpen] = useState(false);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const feedback = useFeedback(t);
  if (!open) {
    return (
      <div>
        <button type="button" className={buttonSecondary} onClick={() => setOpen(true)}>{s.admin.messageMember}</button>
        {feedback.node}
      </div>
    );
  }
  return (
    <form className="space-y-2 rounded-lg border border-slate-200 p-3" aria-label={s.admin.messageMember}
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const { error } = await supabase.rpc("admin_support_start", { p_member: memberId, p_subject: subject, p_body: body });
        setBusy(false);
        if (error) return feedback.fail(error);
        setSubject("");
        setBody("");
        setOpen(false);
        feedback.ok(s.admin.sent);
      }}>
      <label className="block text-sm font-medium">
        {s.subject}
        <input value={subject} onChange={(e) => setSubject(e.target.value)} minLength={3} maxLength={120} required className={inputClass} />
      </label>
      <label className="block text-sm font-medium">
        {s.message}
        <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} rows={4} required className={inputClass} />
      </label>
      <div className="flex gap-2">
        <button type="submit" className={buttonPrimary} disabled={busy || subject.trim().length < 3 || !body.trim()}>{s.admin.send}</button>
        <button type="button" className={buttonSecondary} onClick={() => setOpen(false)}>{s.cancel}</button>
      </div>
      {feedback.node}
    </form>
  );
}
