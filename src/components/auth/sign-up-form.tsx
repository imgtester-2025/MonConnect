"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Captcha, captchaEnabled, type CaptchaHandle } from "@/components/auth/captcha";
import { CodeForm } from "@/components/auth/code-form";
import { useInvitation } from "@/components/auth/invitation";
import { inputClass, Notice } from "@/components/auth/field";
import { useSiteState } from "@/components/site-state";
import { signUpSchema } from "@/lib/auth/validation";
import { publicEnv } from "@/lib/env";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { invitationOnly, signUpsOpen } from "@/lib/site-state";
import { byName } from "@/lib/sort";
import { getSupabase } from "@/lib/supabase/client";

interface Locality {
  slug: string;
  name_en: string;
  name_cy: string;
}

export function SignUpForm({ locale, t }: { locale: Locale; t: Dictionary }) {
  const router = useRouter();
  const supabase = getSupabase();
  const site = useSiteState();
  const invitation = useInvitation();
  const byInvitation = invitationOnly(site.stage);
  // Someone with a good invitation has already been chosen.
  const approval = site.signupApproval && invitation.status !== "ok";
  const open = signUpsOpen(site.stage) || (byInvitation && invitation.status === "ok");
  const [localities, setLocalities] = useState<Locality[]>([]);
  const [termsVersion, setTermsVersion] = useState<string | null>(null);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const captcha = useRef<CaptchaHandle>(null);
  const [pending, setPending] = useState(false);
  const [codeFor, setCodeFor] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "info" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (!supabase || !open) return;
    supabase
      .from("locations")
      .select("slug,name_en,name_cy")
      .neq("kind", "island")
      .order("name_en")
      .then(({ data }) => setLocalities(data ?? []));
    supabase
      .from("site_settings")
      .select("value")
      .eq("key", "legal.terms_version")
      .maybeSingle()
      .then(({ data }) => setTermsVersion(typeof data?.value === "string" ? data.value : null));
  }, [supabase, open]);

  if (codeFor) return <CodeForm locale={locale} t={t} email={codeFor} sent onDone={() => router.push(href(locale, "account"))} />;
  if (!supabase) return <Notice tone="info">{t.auth.notConfigured}</Notice>;
  if (site.status === "loading" || (byInvitation && invitation.status === "loading")) return <p className="mt-6 text-slate-600">{t.admin.common.loading}</p>;
  if (site.status === "error") return <Notice tone="error">{t.auth.genericError}</Notice>;
  if (byInvitation && invitation.status === "error") return <Notice tone="error">{t.auth.genericError}</Notice>;
  if (byInvitation && invitation.status === "invalid") return <Notice tone="error">{t.auth.invitation.invalid}</Notice>;
  // Before launch people register interest instead of joining (spec §11.2).
  if (!open) {
    return (
      <Notice tone="info">
        {byInvitation ? t.auth.invitation.only : t.auth.signupsClosed}{" "}
        <Link className="underline" href={href(locale, "register-interest")}>
          {t.home.registerInterestCta}
        </Link>
      </Notice>
    );
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = signUpSchema.safeParse({
      email: form.get("email"),
      password: form.get("password"),
      displayName: form.get("displayName"),
      locality: form.get("locality"),
      acceptTerms: form.get("acceptTerms") === "on",
      acceptDeals: form.get("acceptDeals") === "on",
    });
    if (!parsed.success || !termsVersion) {
      setMessage({ tone: "error", text: t.auth.genericError });
      return;
    }
    if (captchaEnabled && !captchaToken) {
      setMessage({ tone: "error", text: t.auth.captchaPending });
      return;
    }
    setPending(true);
    const { error } = await supabase!.auth.signUp({
      email: parsed.data.email,
      password: parsed.data.password,
      options: {
        ...(captchaToken ? { captchaToken } : {}),
        emailRedirectTo: `${publicEnv.NEXT_PUBLIC_SITE_URL}${href(locale, "account")}`,
        // Read by the database's new-user trigger. Roles are never taken from here.
        data: {
          display_name: parsed.data.displayName,
          locality: parsed.data.locality,
          locale,
          terms_version: termsVersion,
          ...(invitation.status === "ok" ? { invite: invitation.token } : {}),
        },
      },
    });
    setPending(false);
    captcha.current?.reset();
    if (!error && site.signupByEmail) return setCodeFor(parsed.data.email);
    setMessage(error ? { tone: "error", text: error.code === "over_email_send_rate_limit" ? t.auth.emailLimit : t.auth.genericError } : { tone: "info", text: approval ? t.auth.approval.after : t.auth.checkEmail });
  }

  return (
    <form onSubmit={onSubmit} className="mt-6 space-y-4">
      {byInvitation && invitation.status === "ok" && (
        <div className="rounded-xl bg-sun-300/60 p-4 text-sea-900" data-invited>
          {invitation.label && <p className="font-semibold">{format(t.auth.invitation.forBusiness, { name: invitation.label })}</p>}
          <p>{t.auth.invitation.clock}</p>
        </div>
      )}
      <label className="block">
        <span className="font-medium">{t.auth.displayName}</span>
        <input name="displayName" required minLength={2} maxLength={60} className={inputClass} aria-describedby="dn-hint" />
        <span id="dn-hint" className="mt-1 block text-sm text-slate-600">{t.auth.displayNameHint}</span>
      </label>
      <label className="block">
        <span className="font-medium">{t.auth.email}</span>
        <input name="email" type="email" autoComplete="email" required className={inputClass} />
      </label>
      <label className="block">
        <span className="font-medium">{t.auth.password}</span>
        <input name="password" type="password" autoComplete="new-password" required minLength={10} className={inputClass} aria-describedby="pw-hint" />
        <span id="pw-hint" className="mt-1 block text-sm text-slate-600">{t.auth.passwordHint}</span>
      </label>
      <label className="block">
        <span className="font-medium">{t.auth.locality}</span>
        <select name="locality" required defaultValue="" className={inputClass}>
          <option value="" disabled>{t.auth.chooseLocality}</option>
          {byName(localities, locale).map((l) => (
            <option key={l.slug} value={l.slug}>
              {locale === "cy" ? l.name_cy : l.name_en}
            </option>
          ))}
        </select>
      </label>
      <section aria-labelledby="before-join" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
        <h2 id="before-join" className="text-base font-bold">{t.legal.beforeJoin.title}</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          {t.legal.beforeJoin.points.map((p) => <li key={p}>{p}</li>)}
        </ul>
        <p className="mt-2">{t.legal.beforeJoin.rights}</p>
      </section>
      <label className="flex items-start gap-2">
        <input name="acceptDeals" type="checkbox" required className="mt-1 h-4 w-4" />
        <span>{t.legal.beforeJoin.accept}</span>
      </label>
      <label className="flex items-start gap-2">
        <input name="acceptTerms" type="checkbox" required className="mt-1 h-4 w-4" />
        <span>
          {t.legal.acceptBefore} <Link className="text-teal-700 underline" href={href(locale, "terms")} target="_blank">{t.legal.terms.title}</Link>{" "}
          {t.legal.acceptAnd} <Link className="text-teal-700 underline" href={href(locale, "privacy")} target="_blank">{t.legal.privacy.title}</Link>
        </span>
      </label>
      {approval && <p className="text-sm text-slate-700" data-signup-approval>{site.signupByEmail ? t.auth.approval.beforeEmail : t.auth.approval.before}</p>}
      <Captcha ref={captcha} locale={locale} onToken={setCaptchaToken} />
      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-md bg-teal-600 px-4 py-2.5 font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
      >
        {t.auth.signUpSubmit}
      </button>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <p className="text-sm">
        <Link className="text-teal-700 underline" href={href(locale, "account/sign-in")}>{t.auth.haveAccount}</Link>
      </p>
    </form>
  );
}
