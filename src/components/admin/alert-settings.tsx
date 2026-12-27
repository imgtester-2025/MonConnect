"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { buttonPrimary, buttonSecondary, card, formatDate, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { publicEnv } from "@/lib/env";
import { format } from "@/lib/i18n";

interface AlertState {
  enabled: boolean;
  email: string | null;
  scheduling_available: boolean;
  waiting: number;
  last_sent_at: string | null;
  last_error: string | null;
  last_error_at: string | null;
}
/** Whether the sending service has its secrets, or didn't answer. */
type Service = "ready" | "missing" | "unreachable";

const functionUrl = () => `${(publicEnv.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "")}/functions/v1/moderation-alerts`;

/** Emails to the administrator about reported and held posts. */
export function AlertSettings() {
  const { supabase, t, locale } = useAdmin();
  const a = t.admin.alerts;
  const [state, setState] = useState<AlertState | null>(null);
  const [service, setService] = useState<Service | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const feedback = useFeedback(t);

  const load = useCallback(async () => {
    const [{ data, error }, status] = await Promise.all([
      supabase.rpc("admin_alerts"),
      supabase.functions.invoke("moderation-alerts", { body: { action: "status" } }),
    ]);
    setService(status.error ? "unreachable" : (status.data as { configured?: boolean } | null)?.configured ? "ready" : "missing");
    if (error) return feedback.fail(error);
    const next = data as AlertState | null;
    setState(next);
    setEnabled(next?.enabled ?? false);
    setEmail(next?.email ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => void load(), [load]);

  async function run(fn: string, args: Record<string, unknown>, done: string) {
    setBusy(true);
    const { error } = await supabase.rpc(fn, args);
    setBusy(false);
    if (error) return feedback.fail(error);
    feedback.ok(done);
    await load();
  }

  if (!state || !service) return feedback.node ?? <p className="text-slate-600">{t.admin.common.loading}</p>;
  const working = state.enabled && service === "ready" && !state.last_error;
  const status = service !== "ready" ? a[service] : !state.enabled ? a.off : state.last_error ? format(a.failing, { error: state.last_error, date: formatDate(state.last_error_at, locale) }) : a.on;

  return (
    <form
      noValidate
      aria-labelledby="alert-settings-heading"
      className={`${card} max-w-2xl`}
      data-alerts={working ? "working" : "not-working"}
      onSubmit={(e) => {
        e.preventDefault();
        void run("admin_set_alerts", { p_enabled: enabled, p_email: email, p_function_url: functionUrl() }, t.admin.common.saved);
      }}
    >
      <h2 id="alert-settings-heading" className="text-lg font-bold text-sea-900">{a.title}</h2>
      <p className="mt-1 text-sm text-slate-600">{a.intro}</p>
      <p className={`mt-3 rounded-md p-2 text-sm ${working ? "bg-teal-100 text-teal-700" : "bg-alert-100 text-alert-700"}`}>{status}</p>
      {!state.scheduling_available && <p className="mt-2 text-sm text-alert-700">{a.noSchedule}</p>}
      <label className="mt-4 flex items-center gap-2 font-medium">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} disabled={!enabled && !state.scheduling_available} />
        {a.switch}
      </label>
      <label className="mt-3 block text-sm font-medium">
        {a.email}
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} autoComplete="email" className={inputClass} />
      </label>
      <p className="mt-3 text-sm text-slate-600">
        {state.last_sent_at ? format(a.lastSent, { date: formatDate(state.last_sent_at, locale) }) : a.neverSent}
        {state.waiting > 0 && ` ${format(a.waiting, { count: state.waiting })}`}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="submit" className={buttonPrimary} disabled={busy}>{t.admin.common.save}</button>
        <button type="button" className={buttonSecondary} disabled={busy || !state.enabled || service !== "ready"}
          onClick={() => void run("admin_test_alert", {}, a.testSent)}>
          {a.test}
        </button>
      </div>
      {feedback.node}
    </form>
  );
}
