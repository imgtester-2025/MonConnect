"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Captcha, captchaEnabled, type CaptchaHandle } from "@/components/auth/captcha";
import { inputClass, Notice } from "@/components/auth/field";
import type { Dictionary, Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";
import { FEEDBACK_KINDS, MESSAGE_MAX, MESSAGE_MIN, TURNSTILE_ACTION } from "../../../supabase/functions/_shared/feedback";

type Problem = "closed" | "invalid" | "checkFailed" | "rateLimited" | "error";
const problems: Record<number, Problem> = { 400: "invalid", 403: "checkFailed", 404: "closed", 429: "rateLimited", 503: "closed" };

/** The message form. It stays closed until the bot check is set up, so nothing can arrive unchecked. */
export function FeedbackForm({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const f = t.feedback;
  const [token, setToken] = useState<string | null>(null);
  const captcha = useRef<CaptchaHandle>(null);
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  if (!supabase || !captchaEnabled) {
    return (
      <div data-feedback="closed">
        <Notice tone="info">{f.closed}</Notice>
        <p className="mt-3"><Link className="font-semibold text-teal-700 underline" href={`${href(locale, "account/messages")}?box=team&new=1`}>{f.closedMember}</Link></p>
      </div>
    );
  }
  if (sent) {
    return (
      <div data-feedback="sent">
        <Notice tone="info">{f.sent}</Notice>
        <button type="button" onClick={() => setSent(false)} className="mt-3 font-semibold text-teal-700 underline">{f.another}</button>
      </div>
    );
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (!token) return setProblem(t.auth.captchaPending);
    setPending(true);
    setProblem(null);
    const { data, error } = await supabase!.functions.invoke("feedback", {
      body: {
        kind: form.get("kind"), message: form.get("message"), name: form.get("name"), email: form.get("email"),
        website: form.get("website"), locale, token,
      },
    });
    setPending(false);
    if (!error && data?.status === "ok") {
      setToken(null);
      return setSent(true);
    }
    captcha.current?.reset();
    setProblem(f[problems[(error as { context?: Response } | null)?.context?.status ?? 0] ?? "error"]);
  }

  return (
    <form onSubmit={onSubmit} className="mt-6 space-y-5" aria-labelledby="feedback-form" data-feedback="open">
      <h2 id="feedback-form" className="text-xl font-bold text-sea-900">{f.formTitle}</h2>
      <fieldset>
        <legend className="font-medium">{f.kind}</legend>
        <div className="mt-1 flex flex-wrap gap-x-6">
          {FEEDBACK_KINDS.map((kind, i) => (
            <label key={kind} className="flex min-h-11 items-center gap-2">
              <input type="radio" name="kind" value={kind} defaultChecked={i === 0} />
              {f.kinds[kind]}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="block">
        <span className="font-medium">{f.message}</span>
        <textarea name="message" required minLength={MESSAGE_MIN} maxLength={MESSAGE_MAX} rows={6} className={inputClass} aria-describedby="feedback-hint" />
        <span id="feedback-hint" className="mt-1 block text-sm text-slate-600">{f.messageHint}</span>
      </label>
      <fieldset>
        <legend className="font-medium">{f.replyTitle}</legend>
        <p className="text-sm text-slate-600">{f.replyHint}</p>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-medium">{f.name}<input name="name" autoComplete="name" maxLength={80} className={inputClass} /></label>
          <label className="block text-sm font-medium">{f.email}<input name="email" type="email" autoComplete="email" maxLength={254} className={inputClass} /></label>
        </div>
      </fieldset>
      {/* Honeypot for bots: hidden from people and assistive technology. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 overflow-hidden">
        <label>Website<input type="text" name="website" tabIndex={-1} autoComplete="off" /></label>
      </div>
      <Captcha ref={captcha} locale={locale} action={TURNSTILE_ACTION} onToken={setToken} />
      <p className="rounded-md bg-sea-50 p-3 text-sm text-slate-700">
        {f.privacy} <Link className="font-semibold text-teal-700 underline" href={href(locale, "privacy")}>{t.legal.privacy.title}</Link>
      </p>
      <button type="submit" disabled={pending} className="w-full rounded-md bg-teal-600 px-4 py-2.5 font-semibold text-white hover:bg-teal-700 disabled:opacity-60">
        {pending ? f.sending : f.submit}
      </button>
      {problem && <Notice tone="error">{problem}</Notice>}
      <p className="text-sm text-slate-600">{f.notHere}</p>
    </form>
  );
}
