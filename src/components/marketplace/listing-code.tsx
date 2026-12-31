"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { buttonPrimary, buttonSecondary } from "@/components/admin/ui";
import { inputClass, Notice } from "@/components/auth/field";
import { emailCode } from "@/lib/auth/validation";
import type { Dictionary } from "@/lib/i18n";
import { getSupabase } from "@/lib/supabase/client";

type Sent = "sending" | "sent" | "tooSoon" | "tooMany" | "failed";

/** Emails a code for one listing as soon as it is shown, and publishes once the member types it in. */
export function ListingCode({ listingId, t, onDone }: { listingId: string; t: Dictionary; onDone: () => Promise<void> }) {
  const l = t.auth.listingCode;
  const c = t.auth.code;
  const [sent, setSent] = useState<Sent>("sending");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLElement>(null);
  const started = useRef(false);

  const send = useCallback(async () => {
    setSent("sending");
    setProblem(null);
    const { data, error } = await getSupabase()!.functions.invoke("listing-code", { body: { listingId } });
    const status = (data as { status?: string } | null)?.status;
    // Authenticated since the page was opened, or the code was typed in on another device.
    if (!error && status === "not_needed") return onDone();
    setSent(error ? "failed" : status === "sent" ? "sent" : status === "too_soon" ? "tooSoon" : status === "too_many" ? "tooMany" : "failed");
  }, [listingId, onDone]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    box.current?.scrollIntoView({ block: "center" });
    void send();
  }, [send]);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = emailCode.safeParse(new FormData(event.currentTarget).get("code"));
    if (!code.success) return setProblem(c.wrong);
    setBusy(true);
    setProblem(null);
    const { data, error } = await getSupabase()!.rpc("marketplace_confirm_listing", { p_listing: listingId, p_code: code.data });
    if (error) setProblem(error.message);
    else if (!data) setProblem(c.wrong);
    else await onDone();
    setBusy(false);
  }

  return (
    <section ref={box} aria-labelledby="listing-code-heading" className="space-y-3 rounded-lg border-2 border-teal-600 bg-white p-4" data-listing-code={sent}>
      <h2 id="listing-code-heading" className="text-lg font-bold text-sea-900">{l.title}</h2>
      {sent === "failed" || sent === "tooMany"
        ? <Notice tone="error">{l[sent]}</Notice>
        : <p role="status">{sent === "sending" ? t.admin.common.loading : l[sent]}</p>}
      <form onSubmit={onSubmit} noValidate className="space-y-3">
        <label className="block">
          <span className="font-medium">{c.label}</span>
          <input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={20} className={`${inputClass} text-center text-2xl font-bold tracking-widest`} />
        </label>
        {problem && <Notice tone="error">{problem}</Notice>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={buttonPrimary} disabled={busy || sent === "sending"}>{l.submit}</button>
          <button type="button" className={buttonSecondary} disabled={busy || sent === "sending"} onClick={() => void send()}>{c.resend}</button>
        </div>
      </form>
      <p className="text-sm text-slate-600">{l.why}</p>
    </section>
  );
}
