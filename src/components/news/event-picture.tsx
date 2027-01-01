"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import { fieldLabel } from "@/components/marketplace/shared";
import { EVENT_PICTURES_BUCKET, EVENT_POSTERS_BUCKET, posterFiles, posterUrl, sendPicture } from "@/components/news/poster";
import { smallPoster, type EventPoster } from "@/lib/events";
import { format, type Dictionary } from "@/lib/i18n";

export interface PictureDraft {
  file: File | null;
  rights: boolean;
  credit: string;
}
export const noPicture: PictureDraft = { file: null, rights: false, credit: "" };

interface Mine {
  poster: EventPoster | null;
  request: { path: string; status: "waiting" | "rejected"; note: string | null; credit: string | null } | null;
}

/** Takes down every picture file of an event the member is about to delete. */
export async function clearPictures(supabase: SupabaseClient, eventId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc("event_picture_mine", { p_event: eventId });
  if (error) return false;
  const m = data as Mine | null;
  const waiting = m?.request ? await supabase.storage.from(EVENT_PICTURES_BUCKET).remove([m.request.path]) : null;
  const shown = m?.poster ? await supabase.storage.from(EVENT_POSTERS_BUCKET).remove(posterFiles(m.poster.path)) : null;
  return !waiting?.error && !shown?.error;
}

/**
 * The organiser's photo or poster. On a new event it goes with the event; on a saved one it is sent on its
 * own, so changing a picture never sends the event itself back for approval.
 */
export function EventPicture({ supabase, uid, eventId, t, value, onChange, tick }: {
  supabase: SupabaseClient; uid: string; eventId: string | null; t: Dictionary; value: PictureDraft; onChange: (v: PictureDraft) => void; tick: number;
}) {
  const p = t.news.form.picture;
  const [mine, setMine] = useState<Mine | null>(null);
  const [waitingUrl, setWaitingUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!eventId) return setMine(null);
    const { data } = await supabase.rpc("event_picture_mine", { p_event: eventId });
    const m = data as Mine | null;
    setMine(m);
    const signed = m?.request?.status === "waiting" ? await supabase.storage.from(EVENT_PICTURES_BUCKET).createSignedUrl(m.request.path, 3600) : null;
    setWaitingUrl(signed?.data?.signedUrl ?? null);
  }, [supabase, eventId]);
  useEffect(() => {
    void load();
  }, [load, tick]);
  // The browser keeps the chosen file's name on show unless the box is emptied by hand.
  useEffect(() => {
    if (!value.file && input.current) input.current.value = "";
  }, [value.file]);

  async function run(work: () => Promise<string | null>, done: string) {
    setBusy(true);
    setMessage(null);
    const problem = await work();
    setBusy(false);
    setConfirming(false);
    setMessage(problem ? { tone: "error", text: problem } : { tone: "info", text: done });
    await load();
  }
  const send = () => run(async () => {
    if (!value.rights) return p.needRights;
    const problem = await sendPicture(supabase, uid, eventId!, value.file!, value.credit);
    if (!problem) onChange(noPicture);
    return problem && p[problem];
  }, p.sent);
  const cancel = () => run(async () => {
    const { error } = await supabase.storage.from(EVENT_PICTURES_BUCKET).remove([mine!.request!.path]);
    return error || (await supabase.rpc("event_picture_cancel", { p_event: eventId })).error ? p.removeFailed : null;
  }, p.removed);
  const remove = () => run(async () => {
    const { error } = await supabase.storage.from(EVENT_POSTERS_BUCKET).remove(posterFiles(mine!.poster!.path));
    return error || (await supabase.rpc("event_picture_remove", { p_event: eventId })).error ? p.removeFailed : null;
  }, p.removed);

  const shown = "h-28 w-20 shrink-0 rounded bg-slate-100 object-contain";
  const textButton = "mt-1 text-left font-semibold text-alert-700 underline disabled:opacity-50";
  return (
    <fieldset className="space-y-3 rounded-lg border border-slate-200 p-4" data-event-picture>
      <legend className="px-1 font-semibold text-sea-900">{p.title}</legend>
      <p className="text-sm text-slate-700">{p.intro}</p>
      {mine?.poster && (
        <div className="flex items-start gap-3 text-sm" data-picture="shown">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={posterUrl(supabase, smallPoster(mine.poster.path))} alt="" className={shown} />
          <div>
            <p className="font-medium">{p.onEvent}</p>
            {confirming ? (
              <span className="mt-1 flex flex-wrap items-center gap-2">
                {p.confirmRemove}
                <button type="button" disabled={busy} className="rounded-md bg-alert-700 px-3 py-1 font-semibold text-white" onClick={remove}>{p.confirmYes}</button>
                <button type="button" disabled={busy} className="font-semibold text-teal-700 underline" onClick={() => setConfirming(false)}>{p.keep}</button>
              </span>
            ) : <button type="button" disabled={busy} className={textButton} onClick={() => setConfirming(true)}>{p.remove}</button>}
          </div>
        </div>
      )}
      {mine?.request && (
        <div className="flex items-start gap-3 text-sm" data-picture={mine.request.status}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {waitingUrl && <img src={waitingUrl} alt="" className={shown} />}
          <div className="min-w-0">
            <p className="font-medium">{mine.request.status === "waiting" ? p.waiting : p.rejected}</p>
            {mine.request.note && <p className="break-words text-slate-700">{format(p.reason, { note: mine.request.note })}</p>}
            <button type="button" disabled={busy} className={textButton} onClick={cancel}>{mine.request.status === "waiting" ? p.takeBack : p.clear}</button>
          </div>
        </div>
      )}
      <label className="block" htmlFor="ev-picture">
        <span className={fieldLabel}>{mine?.poster || mine?.request ? p.chooseNew : p.choose}</span>
        <input ref={input} id="ev-picture" type="file" accept="image/jpeg,image/png,image/webp" aria-describedby="ev-picture-hint" onChange={(e) => onChange({ ...value, file: e.target.files?.[0] ?? null })}
          className="mt-1 block w-full text-sm file:mr-3 file:rounded-md file:border file:border-solid file:border-slate-300 file:bg-white file:px-3 file:py-1.5 file:font-semibold file:text-sea-900" />
        <span id="ev-picture-hint" className="mt-0.5 block text-xs text-slate-500">{p.hint}</span>
      </label>
      {value.file && (
        <>
          <label className="flex items-start gap-2 text-sm font-medium">
            <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={value.rights} onChange={(e) => onChange({ ...value, rights: e.target.checked })} />
            {p.rights}
          </label>
          <label className="block" htmlFor="ev-picture-credit">
            <span className={fieldLabel}>{p.credit}</span>
            <input id="ev-picture-credit" className={inputClass} maxLength={120} value={value.credit} onChange={(e) => onChange({ ...value, credit: e.target.value })} />
          </label>
          {eventId
            ? <button type="button" disabled={busy} className="rounded-md bg-teal-600 px-4 py-2 font-semibold text-white hover:bg-teal-700 disabled:opacity-50" onClick={send}>{busy ? p.sending : p.send}</button>
            : <p className="text-sm text-slate-700">{p.withEvent}</p>}
        </>
      )}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
    </fieldset>
  );
}
