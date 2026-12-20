"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Notice } from "@/components/auth/field";
import type { Dictionary } from "@/lib/i18n";
import { getSupabase } from "@/lib/supabase/client";

function useToken(): string {
  return (useSearchParams()?.get("token") ?? "").replace(/[^0-9a-f]/gi, "").slice(0, 128);
}

export function VerifyInterest({ t }: { t: Dictionary }) {
  const token = useToken();
  const [result, setResult] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase || started.current) return;
    started.current = true;
    supabase.rpc("verify_interest", { p_token: token }).then(({ data, error }) => setResult(error ? "error" : String(data)));
  }, [token]);

  if (!getSupabase()) return <Notice tone="info">{t.status.notConnected}</Notice>;
  if (!result) return <p className="mt-4 text-slate-600">…</p>;
  const map: Record<string, [string, "info" | "error"]> = {
    verified: [t.interest.verified, "info"],
    expired: [t.interest.expired, "error"],
    invalid: [t.interest.invalidLink, "error"],
    error: [t.auth.genericError, "error"],
  };
  const [text, tone] = map[result] ?? map.error;
  return <Notice tone={tone}>{text}</Notice>;
}

export function ManageInterest({ t }: { t: Dictionary }) {
  const token = useToken();
  const supabase = getSupabase();
  const [done, setDone] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (!supabase) return <Notice tone="info">{t.status.notConnected}</Notice>;
  if (done) return <Notice tone={done === t.interest.manageFailed ? "error" : "info"}>{done}</Notice>;

  async function act(fn: "unsubscribe_interest" | "delete_interest", success: string) {
    setPending(true);
    const { data, error } = await supabase!.rpc(fn, { p_token: token });
    setPending(false);
    setDone(!error && data === true ? success : t.interest.manageFailed);
  }

  return (
    <div className="mt-4 space-y-4">
      <p className="text-slate-700">{t.interest.manageIntro}</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" disabled={pending} onClick={() => act("unsubscribe_interest", t.interest.unsubscribed)}
          className="rounded-md border border-slate-300 px-4 py-2 font-semibold hover:bg-slate-50 disabled:opacity-60">
          {t.interest.unsubscribe}
        </button>
        <button type="button" disabled={pending} onClick={() => act("delete_interest", t.interest.deleted)}
          className="rounded-md bg-alert-700 px-4 py-2 font-semibold text-white hover:opacity-90 disabled:opacity-60">
          {t.interest.delete}
        </button>
      </div>
    </div>
  );
}
