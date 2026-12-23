"use client";

import { useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { SectionSwitch } from "@/components/admin/section-switch";
import { buttonPrimary, card, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { PlayButton } from "@/components/radio/play-button";
import { usePlayer } from "@/components/radio/player";
import { draftOf, radioColumns, stationToSave, streamProblem, type RadioField, type RadioStation } from "@/lib/radio";

export const RADIO_FLAG = "module.radio";

export function RadioSwitch({ children }: { children?: React.ReactNode }) {
  const r = useAdmin().t.admin.radio;
  return (
    <SectionSwitch flag={RADIO_FLAG} name="radio" title={r.switchTitle} label={r.switchLabel} onText={r.on} offText={r.off}>
      {children}
    </SectionSwitch>
  );
}

export function AdminRadio() {
  return (
    <div className="space-y-6">
      <RadioSwitch />
      <StationForm />
    </div>
  );
}

const maxLength: Partial<Record<RadioField, number>> = { name: 80, about_en: 600, about_cy: 600, frequencies: 80, telephone: 20, email: 200 };

function StationForm() {
  const { supabase, t } = useAdmin();
  const r = t.admin.radio;
  const [draft, setDraft] = useState<Record<RadioField, string> | null>(null);
  const player = usePlayer();
  const feedback = useFeedback(t);
  useEffect(() => {
    void supabase.from("radio_station").select(radioColumns).single<RadioStation>()
      .then(({ data, error }) => (error ? feedback.fail(error) : setDraft(draftOf(data))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  if (!draft) return feedback.node ?? <p className="text-slate-600">{t.admin.common.loading}</p>;

  const stream = draft.stream_url.trim();
  const problem = stream ? streamProblem(stream) : null;
  const field = (f: RadioField, type: "text" | "url" | "email" | "tel" | "area" = "text") => {
    const props = {
      name: `radio-${f}`, value: draft[f], maxLength: maxLength[f] ?? 500, className: inputClass,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft({ ...draft, [f]: e.target.value }),
    };
    return (
      <label className={`block text-sm font-medium ${type === "area" ? "sm:col-span-2" : ""}`}>
        {r.fields[f]}
        {type === "area" ? <textarea rows={2} {...props} /> : <input type={type} required={f === "name"} {...props} />}
      </label>
    );
  };

  return (
    <form
      aria-labelledby="radio-station-heading"
      className={card}
      onSubmit={async (e) => {
        e.preventDefault();
        if (problem) return feedback.fail(r.problems[problem]);
        const value = stationToSave(draft);
        const { data, error } = await supabase.from("radio_station").update(value).eq("id", 1).select("id");
        if (error || !data?.length) return feedback.fail(error ?? t.auth.genericError);
        setDraft(draftOf(value));
        feedback.ok(t.admin.common.saved);
      }}
    >
      <h2 id="radio-station-heading" className="text-xl font-bold text-sea-900">{r.stationTitle}</h2>
      <div className="mt-4 rounded-lg bg-sand-100 p-4">
        {field("stream_url", "url")}
        <p className="mt-2 text-sm text-slate-700">{r.streamHelp}</p>
        <p className="mt-1 text-sm font-semibold text-sea-900">{r.permission}</p>
        {problem && <p role="alert" className="mt-2 text-sm font-semibold text-alert-700">{r.problems[problem]}</p>}
        {stream && !problem && (
          <div className="mt-3 flex items-center gap-3">
            <PlayButton url={stream} station={draft.name || r.test} t={t} />
            <span role="status" className="text-sm font-medium">{player.url === stream && player.status !== "stopped" ? t.radio.status[player.status] : r.test}</span>
          </div>
        )}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {field("name")}
        {field("frequencies")}
        {field("about_en", "area")}
        {field("about_cy", "area")}
        {field("listen_url", "url")}
        {field("schedule_url", "url")}
        {field("website", "url")}
        {field("telephone", "tel")}
        {field("email", "email")}
      </div>
      <button type="submit" className={`${buttonPrimary} mt-4`}>{t.admin.common.save}</button>
      {feedback.node}
    </form>
  );
}
