"use client";

import { useRef, useState } from "react";
import { Captcha, captchaEnabled, type CaptchaHandle } from "@/components/auth/captcha";
import { inputClass, Notice } from "@/components/auth/field";
import { emailCode } from "@/lib/auth/validation";
import { publicEnv } from "@/lib/env";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

/**
 * The code emailed at sign-up. The right one confirms the address and signs the member in, and the database
 * approves the account if that is switched on. `sent` is false when they come here from signing in, because no
 * new email has gone then.
 */
export function CodeForm({ locale, t, email, sent, onDone }: { locale: Locale; t: Dictionary; email: string; sent: boolean; onDone: () => void }) {
  const c = t.auth.code;
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const captcha = useRef<CaptchaHandle>(null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = emailCode.safeParse(new FormData(event.currentTarget).get("code"));
    if (!code.success) return setMessage({ tone: "error", text: c.wrong });
    setPending(true);
    setMessage(null);
    const { error } = await getSupabase()!.auth.verifyOtp({ email, token: code.data, type: "email" });
    setPending(false);
    if (!error) return onDone();
    const text = error.code === "otp_expired" || error.status === 403 ? c.wrong : error.status === 429 ? c.tooMany : t.auth.genericError;
    setMessage({ tone: "error", text });
  }

  async function resend() {
    if (captchaEnabled && !captchaToken) return setMessage({ tone: "error", text: t.auth.captchaPending });
    setPending(true);
    setMessage(null);
    const { error } = await getSupabase()!.auth.resend({
      type: "signup",
      email,
      options: { ...(captchaToken ? { captchaToken } : {}), emailRedirectTo: `${publicEnv.NEXT_PUBLIC_SITE_URL}${href(locale, "account")}` },
    });
    captcha.current?.reset();
    setPending(false);
    setMessage(error ? { tone: "error", text: error.status === 429 ? c.wait : t.auth.genericError } : { tone: "info", text: c.resent });
  }

  return (
    <form onSubmit={onSubmit} className="mt-6 space-y-4" noValidate data-code-form>
      <p className="break-words" role="status">{format(sent ? c.sent : c.needed, { email })}</p>
      <label className="block">
        <span className="font-medium">{c.label}</span>
        <input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={20} required autoFocus
          className={`${inputClass} text-center text-2xl font-bold tracking-widest`} />
      </label>
      <button type="submit" disabled={pending} className="w-full rounded-md bg-teal-600 px-4 py-2.5 font-semibold text-white hover:bg-teal-700 disabled:opacity-60">
        {c.submit}
      </button>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <p className="text-sm text-slate-700">{c.missing}</p>
      <Captcha ref={captcha} locale={locale} onToken={setCaptchaToken} />
      <button type="button" onClick={() => void resend()} disabled={pending} className="w-full text-sm font-semibold text-teal-700 underline">
        {c.resend}
      </button>
    </form>
  );
}
