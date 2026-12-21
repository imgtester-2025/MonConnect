"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import { buttonPrimary, buttonSecondary } from "@/components/admin/ui";
import { announceMessagesChanged } from "@/components/messages/use-unread";
import { DemoBadge, formatDay, listingHref, useMemberId } from "@/components/marketplace/shared";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import type { ListingStatus } from "@/lib/marketplace/model";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

interface Conversation {
  id: string;
  listing_id: string;
  buyer_id: string | null;
  seller_id: string | null;
  last_message_at: string;
  origin: "genuine" | "demo";
  listing: { title: string; status: ListingStatus } | null;
  buyer: { display_name: string } | null;
  seller: { display_name: string } | null;
}

interface Message {
  id: string;
  sender_id: string | null;
  body: string;
  created_at: string;
  read_at: string | null;
}

const REFRESH_MS = 20_000;

export function Inbox({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const router = useRouter();
  const pathname = usePathname();
  const selected = useSearchParams().get("c");
  const uid = useMemberId(supabase);
  const [conversations, setConversations] = useState<Conversation[] | null>(null);
  const [unread, setUnread] = useState<Record<string, number>>({});
  const ib = t.market.inbox;

  const load = useCallback(async () => {
    if (!supabase || !uid) return;
    const [convs, msgs] = await Promise.all([
      supabase
        .from("conversations")
        .select(
          "id, listing_id, buyer_id, seller_id, last_message_at, origin, listing:marketplace_listings(title, status), " +
          "buyer:profiles!conversations_buyer_id_fkey(display_name), seller:profiles!conversations_seller_id_fkey(display_name)",
        )
        .order("last_message_at", { ascending: false })
        .limit(100),
      supabase.from("messages").select("conversation_id").is("read_at", null).neq("sender_id", uid).limit(500),
    ]);
    setConversations((convs.data ?? []) as unknown as Conversation[]);
    const counts: Record<string, number> = {};
    for (const m of (msgs.data ?? []) as { conversation_id: string }[]) counts[m.conversation_id] = (counts[m.conversation_id] ?? 0) + 1;
    setUnread(counts);
  }, [supabase, uid]);

  useEffect(() => {
    if (uid === null) router.replace(href(locale, "account/sign-in"));
    else void load();
  }, [uid, load, router, locale]);

  if (!supabase) return <Notice tone="info">{t.market.unavailable}</Notice>;
  if (!conversations || !uid) return <p className="mt-4 text-slate-600">{t.admin.common.loading}</p>;
  if (conversations.length === 0) return <p className="mt-4 text-slate-700">{ib.empty}</p>;

  const current = conversations.find((c) => c.id === selected) ?? null;
  const otherName = (c: Conversation) =>
    (c.buyer_id === uid ? c.seller?.display_name : c.buyer?.display_name) ?? ib.deletedMember;

  return (
    <div className="mt-4 grid gap-4 md:grid-cols-[18rem_1fr]">
      <nav aria-label={ib.title} className={current ? "hidden md:block" : ""}>
        <ul className="divide-y divide-slate-200 overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
          {conversations.map((c) => (
            <li key={c.id}>
              <Link href={`${pathname}?c=${c.id}`} aria-current={c.id === selected ? "page" : undefined}
                className={`block p-3 hover:bg-sand-100 ${c.id === selected ? "bg-teal-50" : ""}`}>
                <span className="block font-semibold text-sea-900">{otherName(c)} {c.origin === "demo" && <DemoBadge t={t} />}</span>
                <span className="block truncate text-sm text-slate-600">{c.listing?.title ?? "—"}</span>
                <span className="flex justify-between text-xs text-slate-500">
                  {formatDay(c.last_message_at, locale)}
                  {unread[c.id] ? <span className="font-semibold text-teal-700">{format(ib.unread, { count: unread[c.id] })}</span> : null}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {current ? (
        <Thread key={current.id} conversation={current} uid={uid} otherName={otherName(current)} t={t} locale={locale} onActivity={load} />
      ) : (
        <p className="hidden rounded-xl bg-white p-6 text-slate-600 shadow-sm md:block">{ib.choose}</p>
      )}
    </div>
  );
}

function Thread({ conversation, uid, otherName, t, locale, onActivity }: {
  conversation: Conversation; uid: string; otherName: string; t: Dictionary; locale: Locale; onActivity: () => void;
}) {
  const supabase = getSupabase()!;
  const ib = t.market.inbox;
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [reported, setReported] = useState<Set<string>>(new Set());
  const end = useRef<HTMLLIElement>(null);
  const otherId = conversation.buyer_id === uid ? conversation.seller_id : conversation.buyer_id;
  const live = conversation.listing?.status === "published" || conversation.listing?.status === "reserved";

  const load = useCallback(async () => {
    const { data } = await supabase.from("messages").select("id, sender_id, body, created_at, read_at")
      .eq("conversation_id", conversation.id).order("created_at").limit(500);
    const list = (data ?? []) as Message[];
    setMessages(list);
    if (list.some((m) => m.sender_id !== uid && !m.read_at)) {
      await supabase.rpc("marketplace_mark_read", { p_conversation: conversation.id });
      announceMessagesChanged();
      onActivity();
    }
  }, [supabase, conversation.id, uid, onActivity]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => {
    if (!otherId) return;
    supabase.from("user_blocks").select("blocked_id").eq("blocker_id", uid).eq("blocked_id", otherId).maybeSingle()
      .then(({ data }) => setBlocked(Boolean(data)));
  }, [supabase, uid, otherId]);

  // Braces matter: newer browsers return a promise from scrollIntoView, which React would treat as a clean-up.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [messages]);

  async function send() {
    setError(null);
    const { error: err } = await supabase.rpc("marketplace_send_message", { p_conversation: conversation.id, p_body: body });
    if (err) return setError(err.message);
    setBody("");
    await load();
    onActivity();
  }

  async function toggleBlock() {
    if (!otherId) return;
    const { error: err } = await supabase.rpc("marketplace_set_block", { p_user: otherId, p_block: !blocked });
    if (err) return setError(err.message);
    setBlocked(!blocked);
  }

  async function report(messageId: string) {
    const { error: err } = await supabase.from("reports").insert({ reporter_id: uid, target_message_id: messageId, reason: "other" });
    if (err) return setError(err.message);
    setReported((s) => new Set(s).add(messageId));
  }

  return (
    <section className="flex min-h-[28rem] flex-col rounded-xl bg-white shadow-sm ring-1 ring-slate-200" aria-labelledby="thread-heading">
      <header className="border-b border-slate-200 p-4">
        <Link href={href(locale, "account/messages")} className="text-sm font-semibold text-teal-700 underline md:hidden">← {ib.title}</Link>
        <h2 id="thread-heading" className="text-lg font-bold text-sea-900">{format(ib.with, { name: otherName })}</h2>
        <p className="text-sm text-slate-600">
          {live ? (
            <Link href={listingHref(locale, conversation.listing_id)} className="underline">{format(ib.about, { title: conversation.listing?.title ?? "" })}</Link>
          ) : (
            <>{format(ib.about, { title: conversation.listing?.title ?? "—" })} · {ib.listingGone}</>
          )}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className={buttonSecondary} onClick={() => void load()}>{ib.refresh}</button>
          {otherId && <button type="button" className={buttonSecondary} onClick={() => void toggleBlock()}>{blocked ? ib.unblock : ib.block}</button>}
        </div>
      </header>
      <p className="bg-sand-100 px-4 py-2 text-xs text-slate-700">{ib.safety}</p>
      <ol className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
        {messages?.map((m) => {
          const mine = m.sender_id === uid;
          return (
            <li key={m.id} className={`max-w-[85%] ${mine ? "ml-auto text-right" : ""}`}>
              <p className={`inline-block whitespace-pre-wrap rounded-lg px-3 py-2 text-left ${mine ? "bg-teal-600 text-white" : "bg-slate-100 text-slate-900"}`}>
                {m.body}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                {mine ? ib.you : otherName} · {new Intl.DateTimeFormat(locale === "cy" ? ["cy-GB", "en-GB"] : "en-GB", { dateStyle: "short", timeStyle: "short" }).format(new Date(m.created_at))}
                {!mine && (reported.has(m.id)
                  ? <span className="ml-2">{ib.reported}</span>
                  : <button type="button" className="ml-2 underline" onClick={() => void report(m.id)}>{ib.reportMessage}</button>)}
              </p>
            </li>
          );
        })}
        <li ref={end} aria-hidden="true" />
      </ol>
      {blocked ? (
        <p className="border-t border-slate-200 p-4 text-sm text-slate-700">{ib.blocked}</p>
      ) : (
        <form className="flex gap-2 border-t border-slate-200 p-4" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <label className="sr-only" htmlFor="message-body">{ib.placeholder}</label>
          <textarea id="message-body" value={body} onChange={(e) => setBody(e.target.value)} maxLength={2000} rows={2}
            placeholder={ib.placeholder} className={`${inputClass} mt-0 flex-1`} />
          <button type="submit" className={`${buttonPrimary} self-end`} disabled={!body.trim()}>{ib.send}</button>
        </form>
      )}
      {error && <p role="alert" className="px-4 pb-4 text-sm text-alert-700">{error}</p>}
    </section>
  );
}
