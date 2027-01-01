"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { buttonPrimary, buttonSecondary, card, formatDate, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { EVENT_PICTURES_BUCKET, EVENT_POSTERS_BUCKET, posterFiles, storePoster } from "@/components/news/poster";
import { eventHref, pick, type Bilingual } from "@/lib/events";
import { format, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";

interface Request {
  id: string;
  event_id: string;
  storage_path: string;
  credit: string | null;
  created_at: string;
  event: (Bilingual & { moderation: string }) | null;
}

/** Pictures organisers have sent for their own events. Nothing shows on the site until it is approved here. */
export function WaitingPictures({ tick, onChanged }: { tick: number; onChanged: () => void }) {
  const { supabase, t, locale } = useAdmin();
  const p = t.admin.news.pictures;
  const feedback = useFeedback(t);
  const [rows, setRows] = useState<Request[] | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("event_picture_requests")
      .select("id, event_id, storage_path, credit, created_at, event:events(title_en, title_cy, moderation)").eq("status", "waiting").order("created_at").limit(50);
    if (error) return feedback.fail(error);
    setRows((data ?? []) as unknown as Request[]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => {
    void load();
  }, [load, tick]);

  return (
    <section className={card} aria-labelledby="pictures-heading">
      <h2 id="pictures-heading" className="text-lg font-bold text-sea-900">{p.title}</h2>
      <p className="mt-1 max-w-prose text-sm text-slate-700">{p.intro}</p>
      {feedback.node}
      {rows && rows.length === 0 && <p className="mt-2 text-sm text-slate-600">{p.none}</p>}
      <ul className="mt-2 divide-y divide-slate-100" data-waiting-pictures>
        {rows?.map((r) => (
          <Picture key={r.storage_path} request={r} locale={locale as Locale} onDone={(text) => { feedback.ok(text); onChanged(); void load(); }} />
        ))}
      </ul>
    </section>
  );
}

function Picture({ request: r, locale, onDone }: { request: Request; locale: Locale; onDone: (text: string) => void }) {
  const { supabase, t } = useAdmin();
  const p = t.admin.news.pictures;
  const feedback = useFeedback(t);
  const [seen, setSeen] = useState<{ blob: Blob; url: string } | null>(null);
  const [missing, setMissing] = useState(false);
  const [turning, setTurning] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let url: string | null = null;
    let left = false;
    void supabase.storage.from(EVENT_PICTURES_BUCKET).download(r.storage_path).then(({ data }) => {
      if (left) return;
      if (!data) return setMissing(true);
      url = URL.createObjectURL(data);
      setSeen({ blob: data, url });
    });
    return () => {
      left = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [supabase, r.storage_path]);

  async function decide(approve: boolean) {
    feedback.clear();
    setBusy(true);
    try {
      // The copy that goes public is made from the very picture on this screen, not fetched again.
      const stored = approve ? await storePoster(supabase, r.event_id, new File([seen!.blob], "picture", { type: "image/jpeg" })) : null;
      if (stored?.problem) return feedback.fail(new Error(t.news.form.picture[stored.problem]));
      const { data: old, error } = await supabase.rpc("admin_event_picture_decide", { p_id: r.id, p_seen: r.storage_path, p_approve: approve, p_path: stored?.path ?? null, p_note: note.trim() || null });
      const posters = supabase.storage.from(EVENT_POSTERS_BUCKET);
      if (error) {
        if (stored?.path) await posters.remove(posterFiles(stored.path));
        return feedback.fail(error);
      }
      const left = [
        await supabase.storage.from(EVENT_PICTURES_BUCKET).remove([r.storage_path]),
        ...(old ? [await posters.remove(posterFiles(old as string))] : []),
      ].some((x) => x.error);
      onDone(left ? p.filesLeft : approve ? p.approved : p.turnedDown);
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="py-3 text-sm sm:flex sm:items-start sm:gap-4" data-picture-request={r.id}>
      {seen ? (
        <a href={seen.url} target="_blank" rel="noopener noreferrer" className="inline-block max-w-full shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={seen.url} alt={p.alt} className="max-h-96 max-w-full rounded bg-slate-100 sm:max-w-64" />
        </a>
      ) : <p className={missing ? "text-alert-700" : "text-slate-600"}>{missing ? p.missing : t.admin.common.loading}</p>}
      <div className="mt-2 min-w-0 flex-1 sm:mt-0">
        <Link href={eventHref(href(locale, "event"), r.event_id)} className="break-words font-medium text-teal-700 underline">{r.event ? pick(r.event, "title", locale) : ""}</Link>
        <p className="text-slate-600">{format(p.sentOn, { date: formatDate(r.created_at, locale) })}</p>
        {r.event && r.event.moderation !== "published" && <p className="text-slate-600">{p.eventWaiting}</p>}
        {r.credit && <p className="break-words text-slate-600">{format(t.news.event.posterCredit, { name: r.credit })}</p>}
        {turning ? (
          <div className="mt-2 space-y-2">
            <label className="block font-medium" htmlFor={`turn-${r.id}`}>{p.reason}</label>
            <input id={`turn-${r.id}`} className={inputClass} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="flex flex-wrap gap-2">
              <button type="button" className={buttonPrimary} disabled={busy || note.trim().length < 5} onClick={() => decide(false)}>{p.turnDown}</button>
              <button type="button" className={buttonSecondary} disabled={busy} onClick={() => setTurning(false)}>{p.back}</button>
            </div>
          </div>
        ) : (
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={buttonPrimary} disabled={busy || !seen} onClick={() => decide(true)}>{busy ? p.working : p.approve}</button>
            <button type="button" className={buttonSecondary} disabled={busy} onClick={() => setTurning(true)}>{p.turnDown}</button>
          </div>
        )}
        {feedback.node}
      </div>
    </li>
  );
}
