"use client";

import { useCallback, useEffect, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import { SignInPrompt, useMemberId } from "@/components/marketplace/shared";
import { useSiteState } from "@/components/site-state";
import { errorText } from "@/lib/admin/access";
import type { Dictionary, Locale } from "@/lib/i18n";
import { audioExtension, audioProblem, memberships, RADIO_BUCKET, type Membership, type RadioTrack } from "@/lib/radio";
import { getSupabase } from "@/lib/supabase/client";

type Mine = Pick<RadioTrack, "id" | "status" | "title" | "artist" | "storage_path" | "decision_reason">;
const label = "block font-medium text-sea-900";

export function SendMusic({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const uid = useMemberId(supabase);
  const { radio, status } = useSiteState();
  const s = t.radio.send;
  const [mine, setMine] = useState<Mine[]>([]);
  const load = useCallback(async () => {
    if (!supabase || !uid) return;
    const { data } = await supabase.from("radio_tracks").select("id, status, title, artist, storage_path, decision_reason").eq("submitted_by", uid).order("created_at", { ascending: false });
    setMine((data ?? []) as Mine[]);
  }, [supabase, uid]);
  useEffect(() => void load(), [load]);

  if (!supabase) return <Notice tone="info">{t.auth.notConfigured}</Notice>;
  if (uid === undefined || status === "loading") return <p className="mt-4 text-slate-600">{t.radio.loading}</p>;
  return (
    <div className="mt-6 space-y-10">
      {!radio ? <Notice tone="info">{t.radio.off}</Notice> : uid ? <SendForm uid={uid} t={t} onSent={load} /> : <SignInPrompt locale={locale} text={s.signIn} />}
      {/* Stays when the radio is switched off, so permission can always be withdrawn. */}
      {mine.length > 0 && <MyTracks tracks={mine} t={t} onChanged={load} />}
    </div>
  );
}

function SendForm({ uid, t, onSent }: { uid: string; t: Dictionary; onSent: () => Promise<void> }) {
  const supabase = getSupabase()!;
  const s = t.radio.send;
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [agreed, setAgreed] = useState<boolean[]>(s.statements.points.map(() => false));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const problem = file && audioProblem(file);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!file || problem) return setMessage({ tone: "error", text: s.problems[problem || "type"] });
    const v = (name: string) => String(new FormData(form).get(name) ?? "");
    setBusy(true);
    setMessage(null);
    const path = `${uid}/${crypto.randomUUID()}.${audioExtension(file.type)}`;
    const stored = await supabase.storage.from(RADIO_BUCKET).upload(path, file, { contentType: file.type, upsert: false });
    if (stored.error) {
      setBusy(false);
      return setMessage({ tone: "error", text: s.uploadFailed });
    }
    const { error } = await supabase.rpc("radio_submit", {
      p_title: v("title"), p_artist: v("artist"), p_hometown: v("hometown"), p_link: v("link"), p_path: path,
      p_strong_language: v("language") === "yes", p_writers_prs: v("prs"), p_recording_ppl: v("ppl"),
      p_permission_name: v("name"), p_permission_text: s.statements.points.join("\n"), p_agreed: agreed.every(Boolean),
    });
    if (error) await supabase.storage.from(RADIO_BUCKET).remove([path]);
    setBusy(false);
    if (error) return setMessage({ tone: "error", text: errorText(error) });
    form.reset();
    setFile(null);
    setFileKey((k) => k + 1);
    setAgreed(agreed.map(() => false));
    setMessage({ tone: "info", text: s.sent });
    await onSent();
  }

  const membership = (name: "prs" | "ppl") => (
    <fieldset>
      <legend className={label}>{s[name]}</legend>
      <div className="mt-1 flex flex-wrap gap-x-6 gap-y-1">
        {memberships.map((m: Membership) => <label key={m} className="flex min-h-11 items-center gap-2"><input type="radio" name={name} value={m} required className="h-5 w-5" />{s.memberships[m]}</label>)}
      </div>
    </fieldset>
  );
  return (
    <form onSubmit={submit} className="space-y-5" aria-labelledby="send-form">
      <h2 id="send-form" className="text-2xl text-sea-900">{s.formTitle}</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={label}>{s.trackTitle}<input name="title" required maxLength={120} className={inputClass} /></label>
        <label className={label}>{s.artist}<input name="artist" required maxLength={120} className={inputClass} /></label>
        <label className={label}>{s.hometown}<input name="hometown" maxLength={80} className={inputClass} /></label>
        <label className={label}>{s.link}<input name="link" type="url" pattern="https://.*" placeholder="https://" maxLength={300} className={inputClass} /></label>
      </div>
      <label className={label}>{s.file}
        <input key={fileKey} type="file" name="audio" required accept="audio/mpeg,audio/mp4,audio/x-m4a,.mp3,.m4a" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="mt-1 block w-full text-sm" />
        <span className="mt-1 block text-sm font-normal text-slate-600">{s.fileHelp}</span>
      </label>
      {problem && <p role="alert" className="font-semibold text-alert-700">{s.problems[problem]}</p>}
      <fieldset>
        <legend className={label}>{s.strongLanguage}</legend>
        <div className="mt-1 flex gap-6">
          {(["no", "yes"] as const).map((x) => <label key={x} className="flex min-h-11 items-center gap-2"><input type="radio" name="language" value={x} required className="h-5 w-5" />{s.memberships[x]}</label>)}
        </div>
      </fieldset>
      {membership("prs")}
      {membership("ppl")}
      <p className="text-sm text-slate-600">{s.membershipHelp}</p>
      <fieldset className="rounded-xl bg-sand-100 p-4">
        <legend className="float-left mb-2 w-full font-display text-xl font-semibold text-sea-900">{s.statements.title}</legend>
        <ul className="clear-both space-y-2">
          {s.statements.points.map((p, i) => (
            <li key={p}><label className="flex gap-3"><input type="checkbox" required checked={agreed[i]} onChange={(e) => setAgreed(agreed.map((a, j) => (j === i ? e.target.checked : a)))} className="mt-1 h-5 w-5 shrink-0" />{p}</label></li>
          ))}
        </ul>
        <label className={`${label} mt-4`}>{s.name}<input name="name" required minLength={2} maxLength={120} autoComplete="name" className={inputClass} /></label>
      </fieldset>
      <button type="submit" disabled={busy} className="rounded-full bg-teal-700 px-6 py-3 text-lg font-bold text-white hover:bg-sea-900 disabled:opacity-60">{busy ? s.sending : s.submit}</button>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
    </form>
  );
}

function MyTracks({ tracks, t, onChanged }: { tracks: Mine[]; t: Dictionary; onChanged: () => Promise<void> }) {
  const supabase = getSupabase()!;
  const s = t.radio.send;
  const [asking, setAsking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function withdraw(track: Mine) {
    setError(null);
    const { error: failed } = await supabase.rpc("radio_withdraw", { p_track: track.id });
    if (failed) return setError(errorText(failed));
    await supabase.storage.from(RADIO_BUCKET).remove([track.storage_path]);
    setAsking(null);
    await onChanged();
  }
  return (
    <section aria-labelledby="my-tracks">
      <h2 id="my-tracks" className="text-2xl text-sea-900">{s.mine}</h2>
      <ul className="mt-2 divide-y divide-slate-200">
        {tracks.map((x) => (
          <li key={x.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div>
              <p className="font-semibold">{x.title} <span className="font-normal">– {x.artist}</span></p>
              <p className="text-sm text-slate-700">{s.states[x.status]}{x.status === "rejected" && x.decision_reason && `: ${x.decision_reason}`}</p>
            </div>
            {x.status !== "withdrawn" && (asking === x.id ? (
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm">{s.withdrawAsk}</p>
                <button type="button" onClick={() => void withdraw(x)} className="rounded-full bg-alert-700 px-4 py-2 text-sm font-bold text-white">{s.withdraw}</button>
                <button type="button" onClick={() => setAsking(null)} className="rounded-full px-4 py-2 text-sm font-semibold hover:bg-slate-100">{t.admin.common.cancel}</button>
              </div>
            ) : <button type="button" onClick={() => setAsking(x.id)} className="rounded-full border-2 border-teal-700 px-4 py-2 text-sm font-bold text-teal-700 hover:bg-teal-100">{s.withdraw}</button>)}
          </li>
        ))}
      </ul>
      {error && <Notice tone="error">{error}</Notice>}
    </section>
  );
}
