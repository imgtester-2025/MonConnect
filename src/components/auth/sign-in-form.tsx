"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Captcha, captchaEnabled, type CaptchaHandle } from "@/components/auth/captcha";
import { CodeForm } from "@/components/auth/code-form";
import { inputClass, Notice } from "@/components/auth/field";
import { useSiteState } from "@/components/site-state";
import { signInSchema } from "@/lib/auth/validation";
import { publicEnv } from "@/lib/env";
import type { Dictionary, Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { joinHref } from "@/components/business/shared";
import { signUpsOpen } from "@/lib/site-state";
import { getSupabase } from "@/lib/supabase/client";

export function SignInForm({ locale, t }: { locale: Locale; t: Dictionary }) {
  const router = useRouter();
  const supabase = getSupabase();
  const site = useSiteState();
  const [pending, setPending] = useState(false);
  const [codeFor, setCodeFor] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "info" | "error"; text: string } | null>(null);

  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const captcha = useRef<CaptchaHandle>(null);

  if (!supabase) return <Notice tone="info">{t.auth.notConfigured}</Notice>;

  function signedIn() {
    // Only ever the name of a listing, never an address, so a link can't send anyone elsewhere.
    const listing = new URLSearchParams(window.location.search).get("listing");
    router.push(listing ? joinHref(locale, listing) : href(locale, "account"));
  }
  if (codeFor) return <CodeForm locale={locale} t={t} email={codeFor} sent={false} onDone={signedIn} />;

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = signInSchema.safeParse({ email: form.get("email"), password: form.get("password") });
    if (!parsed.success) {
      setMessage({ tone: "error", text: t.auth.invalidCredentials });
      return;
    }
    if (captchaEnabled && !captchaToken) {
      setMessage({ tone: "error", text: t.auth.captchaPending });
      return;
    }
    setPending(true);
    setMessage(null);
    const { error } = await supabase!.auth.signInWithPassword({ ...parsed.data, ...(captchaToken ? { options: { captchaToken } } : {}) });
    captcha.current?.reset();
    setPending(false);
    if (!error) return signedIn();
    // Supabase says this only when the password is right.
    if (error.code === "email_not_confirmed" && site.signupByEmail) return setCodeFor(parsed.data.email);
    setMessage({ tone: "error", text: error.code === "email_not_confirmed" ? t.auth.checkEmail : t.auth.invalidCredentials });
  }

  async function sendMagicLink(event: React.MouseEvent<HTMLButtonElement>) {
    const email = (event.currentTarget.form?.elements.namedItem("email") as HTMLInputElement | null)?.value ?? "";
    const parsed = signInSchema.shape.email.safeParse(email);
    if (!parsed.success) {
      setMessage({ tone: "error", text: t.auth.invalidCredentials });
      return;
    }
    if (captchaEnabled && !captchaToken) {
      setMessage({ tone: "error", text: t.auth.captchaPending });
      return;
    }
    setPending(true);
    // shouldCreateUser: false — magic links sign in existing members; they never create accounts.
    await supabase!.auth.signInWithOtp({
      email: parsed.data,
      options: { ...(captchaToken ? { captchaToken } : {}), shouldCreateUser: false, emailRedirectTo: `${publicEnv.NEXT_PUBLIC_SITE_URL}${href(locale, "account")}` },
    });
    captcha.current?.reset();
    setPending(false);
    // Same message whether or not the address exists, so the form can't be used to probe accounts.
    setMessage({ tone: "info", text: t.auth.magicLinkSent });
  }

  return (
    <form onSubmit={onSubmit} className="mt-6 space-y-4" noValidate>
      <label className="block">
        <span className="font-medium">{t.auth.email}</span>
        <input name="email" type="email" autoComplete="email" required className={inputClass} />
      </label>
      <label className="block">
        <span className="font-medium">{t.auth.password}</span>
        <input name="password" type="password" autoComplete="current-password" className={inputClass} />
      </label>
      <Captcha ref={captcha} locale={locale} onToken={setCaptchaToken} />
      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-md bg-teal-600 px-4 py-2.5 font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
      >
        {t.auth.signInSubmit}
      </button>
      <button type="button" onClick={sendMagicLink} disabled={pending} className="w-full text-sm font-semibold text-teal-700 underline">
        {t.auth.magicLink}
      </button>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      {signUpsOpen(site.stage) && (
        <p className="text-sm">
          <Link className="text-teal-700 underline" href={href(locale, "account/sign-up")}>
            {t.auth.noAccount}
          </Link>
        </p>
      )}
    </form>
  );
}
