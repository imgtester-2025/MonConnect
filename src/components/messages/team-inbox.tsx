"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { buttonPrimary, buttonSecondary } from "@/components/admin/ui";
import { inputClass, Notice } from "@/components/auth/field";
import { DemoBadge, fieldLabel, formatDay, useMemberId } from "@/components/marketplace/shared";
import { announceMessagesChanged } from "@/components/messages/use-unread";
import type { Dictionary, Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

export interface TeamThread {
  id: string;
  subject: string;
  status: "open" | "closed";
  last_message_at: string;
  origin: "genuine" | "demo";
  started_by_staff: boolean;
  unread: boolean;
}

interface TeamMessage {
  id: string;
  from_staff: boolean;
  body: string;
  created_at: string;
}

const REFRESH_MS = 30_000;

export function timeStamp(value: string, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === "cy" ? ["cy-GB", "en-GB"] : "en-GB", { dateStyle: "short", timeStyle: "short" }).format(new Date(value));
}

/** The member's conversations with the Hello Anglesey team ("Contact the team"). */
export function TeamInbox({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const selected = params.get("t");
  const composing = params.get("new") === "1";
  const uid = useMemberId(supabase);
  const [threads, setThreads] = useState<TeamThread[] | null>(null);
  const [failed, setFailed] = useState(false);
  const s = t.support;
  const base = `${pathname}?box=team`;

  const load = useCallback(async () => {
    if (!supabase || !uid) return;
    const { data, error } = await supabase.rpc("support_my_threads");
    setFailed(Boolean(error));
    setThreads((data ?? []) as TeamThread[]);
  }, [supabase, uid]);

  useEffect(() => {
    if (uid === null) router.replace(href(locale, "account/sign-in"));
    else void load();
  }, [uid, load, router, locale]);

  if (!supabase) return <Notice tone="info">{t.market.unavailable}</Notice>;
  if (failed) return <Notice tone="error">{s.loadFailed}</Notice>;
  if (!threads || !uid) return <p className="mt-4 text-slate-600">{t.admin.common.loading}</p>;

  const current = threads.find((c) => c.id === selected) ?? null;
  const showList = !current && !composing;

  return (
    <div className="mt-4 grid gap-4 md:grid-cols-[18rem_1fr]">
      <div className={showList ? "" : "hidden md:block"}>
        <p className="text-sm text-slate-700">{s.intro}</p>
        <Link href={`${base}&new=1`} className={`${buttonPrimary} mt-3 inline-block`} data-team-new>{s.newConversation}</Link>
        {threads.length === 0 ? (
          <p className="mt-4 text-slate-700">{s.empty}</p>
        ) : (
          <nav aria-label={t.support.tabs.team} className="mt-4">
            <ul className="divide-y divide-slate-200 overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
              {threads.map((c) => (
                <li key={c.id}>
                  <Link href={`${base}&t=${c.id}`} aria-current={c.id === selected ? "page" : undefined}
                    className={`block p-3 hover:bg-sand-100 ${c.id === selected ? "bg-teal-50" : ""}`}>
                    <span className="block font-semibold text-sea-900">{c.subject} {c.origin === "demo" && <DemoBadge t={t} />}</span>
                    <span className="flex justify-between gap-2 text-xs text-slate-500">
                      <span>{formatDay(c.last_message_at, locale)}{c.status === "closed" ? ` · ${s.admin.closed}` : ""}</span>
                      {c.unread && <span className="font-semibold text-teal-700">{s.newReply}</span>}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </div>
      {composing ? (
        <NewTeamMessage t={t} onCancel={() => router.push(base)} onSent={async (id) => {
          await load();
          router.push(`${base}&t=${id}&sent=1`);
        }} />
      ) : current ? (
        <TeamThreadView key={current.id} thread={current} t={t} locale={locale} backHref={base} onActivity={load} />
      ) : (
        <p className="hidden rounded-xl bg-white p-6 text-slate-600 shadow-sm md:block">{s.choose}</p>
      )}
    </div>
  );
}

function NewTeamMessage({ t, onCancel, onSent }: { t: Dictionary; onCancel: () => void; onSent: (id: string) => void }) {
  const supabase = getSupabase()!;
  const s = t.support;
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="space-y-3 rounded-xl bg-white p-5 shadow-sm ring-1 ring-slate-200"
      aria-labelledby="team-new-heading"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const { data, error: err } = await supabase.rpc("support_start", { p_subject: subject, p_body: body });
        setBusy(false);
        if (err) return setError(err.message);
        onSent(data as string);
      }}
    >
      <h2 id="team-new-heading" className="text-lg font-bold text-sea-900">{s.newConversation}</h2>
      <label className={fieldLabel}>
        {s.subject}
        <input value={subject} onChange={(e) => setSubject(e.target.value)} minLength={3} maxLength={120} required
          className={inputClass} aria-describedby="team-subject-hint" name="subject" />
        <span id="team-subject-hint" className="mt-0.5 block text-xs text-slate-500">{s.subjectHint}</span>
      </label>
      <label className={fieldLabel}>
        {s.message}
        <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} rows={6} required className={inputClass} name="message" />
      </label>
      <p className="text-xs text-slate-600">{s.privacy}</p>
      <div className="flex gap-2">
        <button type="submit" className={buttonPrimary} disabled={busy || subject.trim().length < 3 || !body.trim()}>{s.send}</button>
        <button type="button" className={buttonSecondary} onClick={onCancel}>{s.cancel}</button>
      </div>
      {error && <p role="alert" className="text-sm text-alert-700">{error}</p>}
    </form>
  );
}

function TeamThreadView({ thread, t, locale, backHref, onActivity }: {
  thread: TeamThread; t: Dictionary; locale: Locale; backHref: string; onActivity: () => void;
}) {
  const supabase = getSupabase()!;
  const s = t.support;
  const justSent = useSearchParams().get("sent") === "1";
  const [messages, setMessages] = useState<TeamMessage[] | null>(null);
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLLIElement>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from("support_messages").select("id, from_staff, body, created_at")
      .eq("thread_id", thread.id).order("created_at").limit(500);
    setMessages((data ?? []) as TeamMessage[]);
  }, [supabase, thread.id]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => {
    if (!thread.unread) return;
    void supabase.rpc("support_mark_read", { p_thread: thread.id }).then(() => {
      announceMessagesChanged();
      onActivity();
    });
  }, [supabase, thread.id, thread.unread, onActivity]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [messages]);

  async function send() {
    setError(null);
    const { error: err } = await supabase.rpc("support_reply", { p_thread: thread.id, p_body: body });
    if (err) return setError(err.message);
    setBody("");
    await load();
    onActivity();
  }

  return (
    <section className="flex min-h-[28rem] flex-col rounded-xl bg-white shadow-sm ring-1 ring-slate-200" aria-labelledby="team-thread-heading" data-team-thread>
      <header className="border-b border-slate-200 p-4">
        <Link href={backHref} className="text-sm font-semibold text-teal-700 underline md:hidden">← {s.back}</Link>
        <h2 id="team-thread-heading" className="text-lg font-bold text-sea-900">{thread.subject}</h2>
        <p className="text-sm text-slate-600">{s.team}{thread.started_by_staff ? ` · ${s.fromTeam}` : ""}</p>
      </header>
      {justSent && <p role="status" className="bg-mint-100 px-4 py-2 text-sm font-semibold text-teal-700">{s.sentNote}</p>}
      <ol className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
        {messages?.map((m) => {
          const mine = !m.from_staff;
          return (
            <li key={m.id} className={`max-w-[85%] ${mine ? "ml-auto text-right" : ""}`}>
              <p className={`inline-block whitespace-pre-wrap rounded-lg px-3 py-2 text-left ${mine ? "bg-teal-600 text-white" : "bg-sun-300/60 text-slate-900"}`}>
                {m.body}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">{mine ? s.you : s.team} · {timeStamp(m.created_at, locale)}</p>
            </li>
          );
        })}
        <li ref={end} aria-hidden="true" />
      </ol>
      {thread.status === "closed" && <p className="bg-sand-100 px-4 py-2 text-sm text-slate-700">{s.closedNote}</p>}
      <form className="flex gap-2 border-t border-slate-200 p-4" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <label className="sr-only" htmlFor="team-reply">{s.placeholder}</label>
        <textarea id="team-reply" value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} rows={2}
          placeholder={s.placeholder} className={`${inputClass} mt-0 flex-1`} />
        <button type="submit" className={`${buttonPrimary} self-end`} disabled={!body.trim()}>{s.reply}</button>
      </form>
      {error && <p role="alert" className="px-4 pb-4 text-sm text-alert-700">{error}</p>}
    </section>
  );
}
