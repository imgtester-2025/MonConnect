"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { AdminTools } from "@/components/admin/admin-tools";
import { SectionSwitch } from "@/components/admin/section-switch";
import { buttonPrimary, buttonSecondary, card, formatDate, ReasonField, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { isValidReason } from "@/lib/admin/access";
import { format } from "@/lib/i18n";
import { adminLists, licencesNeeded, memberships, RADIO_BUCKET, tidyStationPage, type Membership, type RadioTrack } from "@/lib/radio";
import { stationLinks, type RadioNow } from "../../../supabase/functions/_shared/radio";

export const RADIO_FLAG = "module.radio";

export function RadioSwitch({ children }: { children?: React.ReactNode }) {
  const r = useAdmin().t.admin.radio;
  return <SectionSwitch flag={RADIO_FLAG} name="station" title={r.switchTitle} label={r.switchLabel} onText={r.on} offText={r.off}>{children}</SectionSwitch>;
}

export function AdminRadio() {
  return (
    <AdminTools section="radio" panels={{ tracks: <Tracks />, station: <Station />, switch: <RadioSwitch /> }} />
  );
}

function Tracks() {
  const { supabase, t } = useAdmin();
  const r = t.admin.radio;
  const [tracks, setTracks] = useState<RadioTrack[] | null>(null);
  const feedback = useFeedback(t);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from("radio_tracks")
      .select("id, status, title, artist, hometown, link, storage_path, strong_language, writers_prs, recording_ppl, permission_name, permission_text, permission_at, on_station, decision_reason")
      .or("status.in.(waiting,approved),on_station.is.true").order("created_at");
    if (error) feedback.fail(error);
    else setTracks(data as RadioTrack[]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => void load(), [load]);
  if (!tracks) return feedback.node ?? <p className="text-slate-600">{t.admin.common.loading}</p>;
  const lists = adminLists(tracks);
  return (
    <>
      {(["takeOff", "waiting", "toAdd", "onStation"] as const).filter((k) => k !== "takeOff" || lists.takeOff.length > 0).map((k) => (
        <section key={k} aria-labelledby={`radio-${k}`} data-radio-list={k} className={`${card} ${k === "takeOff" ? "border-l-8 border-alert-700" : ""}`}>
          <h2 id={`radio-${k}`} className="text-lg font-bold text-sea-900">{r.lists[k].title} ({lists[k].length})</h2>
          <p className="mt-1 text-sm text-slate-600">{r.lists[k].help}</p>
          <ul className="mt-2 divide-y divide-slate-200">{lists[k].map((x) => <Track key={x.id} track={x} onChanged={load} />)}</ul>
        </section>
      ))}
    </>
  );
}

function Track({ track: x, onChanged }: { track: RadioTrack; onChanged: () => Promise<void> }) {
  const { supabase, t, locale } = useAdmin();
  const r = t.admin.radio;
  const [url, setUrl] = useState<string | null>(null);
  const [prs, setPrs] = useState(x.writers_prs);
  const [ppl, setPpl] = useState(x.recording_ppl);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const feedback = useFeedback(t);
  const needed = licencesNeeded({ writers_prs: prs, recording_ppl: ppl });

  async function open(download: boolean) {
    const name = `${x.artist} - ${x.title}`.replace(/[^\p{L}\p{N} '&-]/gu, "") + x.storage_path.slice(x.storage_path.lastIndexOf("."));
    const { data, error } = await supabase.storage.from(RADIO_BUCKET).createSignedUrl(x.storage_path, 3600, download ? { download: name } : undefined);
    if (error) return feedback.fail(error);
    if (download) window.location.assign(data.signedUrl);
    else setUrl(data.signedUrl);
  }
  async function run(call: PromiseLike<{ error: unknown }>) {
    setBusy(true);
    const { error } = await call;
    setBusy(false);
    if (error) return feedback.fail(error);
    await onChanged();
  }
  const decide = (approve: boolean) => run(supabase.rpc("admin_radio_decide", { p_track: x.id, p_approve: approve, p_reason: reason, p_writers_prs: prs, p_recording_ppl: ppl }));
  const onStation = (on: boolean) => run(supabase.rpc("admin_radio_on_station", { p_track: x.id, p_on: on }));
  const choose = (label: string, value: Membership, set: (m: Membership) => void) => (
    <label className="text-sm font-medium">{label}
      <select value={value} onChange={(e) => set(e.target.value as Membership)} className={inputClass}>
        {memberships.map((m) => <option key={m} value={m}>{t.radio.send.memberships[m]}</option>)}
      </select>
    </label>
  );

  return (
    <li className="space-y-3 py-4" data-radio-track={x.title}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-semibold">{x.title} – {x.artist}{x.hometown && `, ${x.hometown}`}</p>
          {x.strong_language && <p className="text-sm font-semibold text-alert-700">{r.strongLanguage}</p>}
          {x.link && <a href={x.link} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-sm text-teal-700 underline">{x.link}</a>}
        </div>
        {x.status !== "withdrawn" && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonSecondary} onClick={() => void open(false)}>{r.listen}</button>
            {x.status === "approved" && <button type="button" className={buttonSecondary} onClick={() => void open(true)}>{r.download}</button>}
          </div>
        )}
      </div>
      {url && <audio controls autoPlay src={url} className="w-full" />}
      <details className="text-sm">
        <summary className="cursor-pointer font-medium">{format(r.permission, { name: x.permission_name, date: formatDate(x.permission_at, locale) })}</summary>
        <p className="mt-1 whitespace-pre-line rounded bg-slate-50 p-3">{x.permission_text}</p>
      </details>
      {x.status === "waiting" && (
        <div className="grid gap-3 sm:grid-cols-2">
          {choose(r.prs, prs, setPrs)}
          {choose(r.ppl, ppl, setPpl)}
          {needed.length > 0 && <p className="text-sm font-semibold text-alert-700 sm:col-span-2">{format(r.needsLicence, { licences: needed.map((n) => n.toUpperCase()).join(", ") })}</p>}
        </div>
      )}
      {x.status !== "withdrawn" && x.status !== "rejected" && <ReasonField t={t} id={`reason-${x.id}`} value={reason} onChange={setReason} />}
      <div className="flex flex-wrap gap-2">
        {x.status === "waiting" && <button type="button" className={buttonPrimary} disabled={busy || needed.length > 0} onClick={() => void decide(true)}>{r.approve}</button>}
        {x.status === "approved" && !x.on_station && <button type="button" className={buttonPrimary} disabled={busy} onClick={() => void onStation(true)}>{r.added}</button>}
        {x.on_station && x.status !== "approved" && <button type="button" className={buttonPrimary} disabled={busy} onClick={() => void onStation(false)}>{r.takenOff}</button>}
        {(x.status === "waiting" || x.status === "approved") && <button type="button" className={buttonSecondary} disabled={busy || !isValidReason(reason)} onClick={() => void decide(false)}>{r.reject}</button>}
      </div>
      {feedback.node}
    </li>
  );
}

const fields = ["station_page", "stream_url", "prs_licence", "ppl_licence"] as const;
type Draft = Record<(typeof fields)[number], string>;

function Station() {
  const { supabase, t } = useAdmin();
  const r = t.admin.radio;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [check, setCheck] = useState<string | null>(null);
  const feedback = useFeedback(t);
  const show = (row: Record<string, string | null>) => {
    setDraft(Object.fromEntries(fields.map((f) => [f, row[f] ?? ""])) as Draft);
    setSaved(row.station_page);
  };
  useEffect(() => {
    void supabase.from("radio_station").select(fields.join(", ")).eq("id", 1).single<Record<string, string | null>>()
      .then(({ data, error }) => (error ? feedback.fail(error) : show(data)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  if (!draft) return feedback.node;
  const links = stationLinks(saved);

  return (
    <form aria-labelledby="radio-station-heading" className={card} onSubmit={async (e) => {
      e.preventDefault();
      setCheck(null);
      const page = tidyStationPage(draft.station_page);
      if (page && !stationLinks(page)) return feedback.fail(r.pageProblem);
      const value = Object.fromEntries(fields.map((f) => [f, (f === "station_page" ? page : draft[f].trim()) || null]));
      const { data, error } = await supabase.from("radio_station").update(value).eq("id", 1).select("id");
      if (error || !data?.length) return feedback.fail(error ?? t.auth.genericError);
      show(value);
      feedback.ok(t.admin.common.saved);
    }}>
      <h2 id="radio-station-heading" className="text-lg font-bold text-sea-900">{r.stationTitle}</h2>
      <p className="mt-1 text-sm text-slate-600">{r.stationHelp}</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {fields.map((f) => (
          <label key={f} className={`block text-sm font-medium ${f === "station_page" ? "sm:col-span-2" : ""}`}>{r.fields[f]}
            <input name={`radio-${f}`} value={draft[f]} maxLength={f.endsWith("licence") ? 60 : 300} onChange={(e) => setDraft({ ...draft, [f]: e.target.value })} className={inputClass}
              placeholder={f === "station_page" ? "https://station.example/public/hello_anglesey" : undefined} spellCheck={false} />
          </label>
        ))}
      </div>
      <p className="mt-2 text-sm text-slate-600">{r.licenceHelp}</p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="submit" className={buttonPrimary}>{t.admin.common.save}</button>
        {links && (
          <>
            <button type="button" className={buttonSecondary} onClick={async () => {
              setCheck(t.admin.common.loading);
              const { data, error } = await supabase.functions.invoke("radio-now", { body: {} });
              setCheck(r.checks[error ? "unavailable" : (data as RadioNow).status]);
            }}>{r.check}</button>
            <a href={links.desk} target="_blank" rel="noopener noreferrer" className={buttonSecondary}>{r.desk}</a>
          </>
        )}
      </div>
      {check && <p role="status" className="mt-2 text-sm font-medium">{check}</p>}
      {feedback.node}
    </form>
  );
}
