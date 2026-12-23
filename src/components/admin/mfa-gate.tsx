"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import type { Dictionary } from "@/lib/i18n";

interface Enrolment {
  factorId: string;
  qr: string;
  secret: string;
}

/** Enrols an authenticator app (first time) or verifies a code, raising the session to AAL2. */
export function MfaGate({ supabase, t, onVerified }: { supabase: SupabaseClient; t: Dictionary; onVerified: () => void }) {
  const a = t.admin.access;
  const [factorId, setFactorId] = useState<string | null>(null);
  const [enrolment, setEnrolment] = useState<Enrolment | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    supabase.auth.mfa.listFactors().then(({ data }) => {
      const verified = data?.totp?.find((f) => f.status === "verified");
      setFactorId(verified?.id ?? null);
      setLoaded(true);
    });
  }, [supabase]);

  async function startEnrolment() {
    setError(null);
    const { data, error: err } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `${t.meta.siteName} ${Date.now()}` });
    if (err || !data) return setError(err?.message ?? t.auth.genericError);
    setEnrolment({ factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  }

  async function verify(event: React.FormEvent) {
    event.preventDefault();
    const id = enrolment?.factorId ?? factorId;
    if (!id || !/^\d{6}$/.test(code)) return setError(a.mfaInvalid);
    setPending(true);
    const { error: err } = await supabase.auth.mfa.challengeAndVerify({ factorId: id, code });
    setPending(false);
    if (err) return setError(a.mfaInvalid);
    onVerified();
  }

  if (!loaded) return <p className="text-slate-600">{a.checking}</p>;

  return (
    <section className="max-w-md rounded-xl bg-white p-6 shadow-sm">
      <h2 className="text-xl font-bold text-sea-900">{a.mfaTitle}</h2>
      <p className="mt-2 text-slate-700">{a.mfaIntro}</p>
      {!factorId && !enrolment && (
        <button type="button" onClick={startEnrolment} className="mt-4 rounded-md bg-teal-600 px-4 py-2 font-semibold text-white hover:bg-teal-700">
          {a.mfaStart}
        </button>
      )}
      {enrolment && (
        <div className="mt-4">
          <p className="text-slate-700">{a.mfaEnrolStep}</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- QR code is an inline SVG data URL from Supabase */}
          <img src={enrolment.qr} alt="" className="mx-auto mt-3 h-48 w-48" />
          <p className="mt-2 text-sm text-slate-600">
            {a.mfaSecret} <code className="break-all rounded bg-slate-100 px-1">{enrolment.secret}</code>
          </p>
        </div>
      )}
      {(factorId || enrolment) && (
        <form onSubmit={verify} className="mt-4 space-y-3">
          {factorId && !enrolment && <p className="text-slate-700">{a.mfaVerifyStep}</p>}
          <label className="block">
            <span className="font-medium">{a.mfaCode}</span>
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              className={inputClass}
            />
          </label>
          <button type="submit" disabled={pending} className="rounded-md bg-teal-600 px-4 py-2 font-semibold text-white hover:bg-teal-700 disabled:opacity-60">
            {a.mfaVerify}
          </button>
        </form>
      )}
      {error && <Notice tone="error">{error}</Notice>}
    </section>
  );
}
