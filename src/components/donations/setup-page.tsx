"use client";

import { useCallback, useEffect, useState } from "react";
import { Notice } from "@/components/auth/field";
import { charityName } from "@/lib/donations";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { getSupabase } from "@/lib/supabase/client";

interface Setup { year: number; name_en: string; name_cy: string; started: boolean; ready: boolean }

/** The charity's private page for connecting its Stripe account. Stripe sends people back here afterwards. */
export function DonationSetup({ locale, t }: { locale: Locale; t: Dictionary }) {
  const s = t.donations.setup;
  const [setup, setSetup] = useState<Setup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const call = useCallback(async (action: "status" | "link") => {
    const token = new URLSearchParams(window.location.search).get("k") ?? "";
    const { data, error: failed } = (await getSupabase()?.functions.invoke("donation-connect", { body: { token, action, locale } })) ?? { data: null, error: true };
    if (failed) {
      setError((failed as { context?: Response }).context?.status === 404 ? s.notFound : s.failed);
      return null;
    }
    return data as Setup | { url: string };
  }, [locale, s]);

  useEffect(() => {
    void call("status").then((r) => r && "year" in r && setSetup(r));
  }, [call]);

  async function go() {
    setBusy(true);
    setError(null);
    const r = await call("link");
    if (r && "url" in r && r.url.startsWith("https://connect.stripe.com/")) return window.location.assign(r.url);
    if (r && "year" in r) setSetup(r);
    setBusy(false);
  }

  if (!setup) return error ? <Notice tone="error">{error}</Notice> : <p className="mt-4 text-slate-600">{t.donations.loading}</p>;
  if (setup.ready) return <Notice tone="info">{s.ready}</Notice>;
  return (
    <div className="mt-4 space-y-4 text-slate-800">
      <p className="text-lg">{format(s.intro, { name: charityName(setup, locale), year: setup.year })}</p>
      {setup.started && <Notice tone="info">{s.waiting}</Notice>}
      <h2 className="text-xl font-bold text-sea-900">{s.what}</h2>
      <ul className="list-disc space-y-1.5 pl-6">{Object.values(s.needs).map((n) => <li key={n}>{n}</li>)}</ul>
      <p>{s.note}</p>
      <p>{s.fees}</p>
      {error && <Notice tone="error">{error}</Notice>}
      <button type="button" onClick={go} disabled={busy} className="rounded-full bg-sun-400 px-6 py-3 text-lg font-bold text-sea-900 shadow hover:bg-sun-300 disabled:opacity-60">
        {busy ? s.opening : setup.started ? s.resume : s.start}
      </button>
    </div>
  );
}
