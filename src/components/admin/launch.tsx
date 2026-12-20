"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { buttonPrimary, buttonSecondary, card, formatDate, ReasonField, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { allowedStages, confirmationMatches, isValidReason, type Environment, type LaunchStage } from "@/lib/admin/access";
import { format } from "@/lib/i18n";

interface LaunchState {
  environment: Environment;
  stage: LaunchStage;
  maintenance_mode: boolean;
  changed_at: string;
}

const gates = ["content", "transport", "founders", "listings", "moderation", "security", "welsh", "legal"] as const;

export function AdminLaunch() {
  const { supabase, t, locale } = useAdmin();
  const l = t.admin.launch;
  const [state, setState] = useState<LaunchState | null>(null);
  const [target, setTarget] = useState<LaunchStage | "">("");
  const [confirm, setConfirm] = useState("");
  const [reason, setReason] = useState("");
  const [maintReason, setMaintReason] = useState("");
  const [busy, setBusy] = useState(false);
  const feedback = useFeedback(t);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("launch_state").select("environment, stage, maintenance_mode, changed_at").single();
    if (error) return feedback.fail(error);
    setState(data as LaunchState);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => void load(), [load]);

  if (!state) return feedback.node ?? <p className="text-slate-600">{t.admin.common.loading}</p>;

  const options = allowedStages(state.environment).filter((s) => s !== state.stage);

  async function changeStage(event: React.FormEvent) {
    event.preventDefault();
    if (!target) return;
    setBusy(true);
    const { error } = await supabase.rpc("admin_set_launch_stage", { p_stage: target, p_confirm: confirm.trim(), p_reason: reason });
    setBusy(false);
    if (error) return feedback.fail(error);
    feedback.ok(t.admin.common.saved);
    setTarget("");
    setConfirm("");
    setReason("");
    void load();
  }

  async function toggleMaintenance() {
    setBusy(true);
    const { error } = await supabase.rpc("admin_set_maintenance", { p_on: !state!.maintenance_mode, p_reason: maintReason });
    setBusy(false);
    if (error) return feedback.fail(error);
    setMaintReason("");
    void load();
  }

  return (
    <div className="space-y-6">
      <p className="max-w-3xl text-slate-700">{l.intro}</p>
      {feedback.node}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className={card} aria-labelledby="stage-heading">
          <h2 id="stage-heading" className="text-xl font-bold text-sea-900">{l.currentStage}: {l.stages[state.stage]}</h2>
          <p className="mt-1 text-xs text-slate-500">{formatDate(state.changed_at, locale)}</p>
          <p className="mt-2 text-sm text-slate-600">{format(l.environmentNote, { environment: state.environment })}</p>
          {options.length > 0 && (
            <form onSubmit={changeStage} className="mt-4 space-y-3">
              <label className="block">
                <span className="text-sm font-medium">{l.changeTo}</span>
                <select value={target} onChange={(e) => setTarget(e.target.value as LaunchStage)} className={inputClass}>
                  <option value="" />
                  {options.map((s) => <option key={s} value={s}>{l.stages[s]}</option>)}
                </select>
              </label>
              {target && (
                <label className="block">
                  <span className="text-sm font-medium">{format(l.typeToConfirm, { stage: target })}</span>
                  <input value={confirm} onChange={(e) => setConfirm(e.target.value)} className={inputClass + " font-mono"} autoComplete="off" spellCheck={false} />
                </label>
              )}
              <ReasonField t={t} id="stage-reason" value={reason} onChange={setReason} />
              <button type="submit" className={buttonPrimary} disabled={busy || !target || !confirmationMatches(confirm, target) || !isValidReason(reason)}>
                {l.change}
              </button>
            </form>
          )}
        </section>

        <section className={card} aria-labelledby="maint-heading">
          <h2 id="maint-heading" className="text-xl font-bold text-sea-900">
            {l.maintenanceTitle}: {state.maintenance_mode ? t.admin.dashboard.on : t.admin.dashboard.off}
          </h2>
          <div className="mt-4 space-y-3">
            <ReasonField t={t} id="maint-reason" value={maintReason} onChange={setMaintReason} />
            <button type="button" className={state.maintenance_mode ? buttonPrimary : buttonSecondary} disabled={busy || !isValidReason(maintReason)} onClick={toggleMaintenance}>
              {state.maintenance_mode ? l.maintenanceOff : l.maintenanceOn}
            </button>
          </div>
        </section>
      </div>

      <DemoReset environment={state.environment} />

      <section className={card} aria-labelledby="ready-heading">
        <h2 id="ready-heading" className="text-xl font-bold text-sea-900">{l.readinessTitle}</h2>
        <p className="mt-1 text-sm text-slate-600">{l.readinessIntro}</p>
        <ul className="mt-3 divide-y divide-slate-100">
          {gates.map((g) => (
            <li key={g} className="flex items-center justify-between gap-3 py-2">
              <span>{l.gates[g]}</span>
              <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">{l.needsConfirmation}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function DemoReset({ environment }: { environment: Environment }) {
  const { supabase, t } = useAdmin();
  const d = t.admin.demo;
  const [confirm, setConfirm] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const feedback = useFeedback(t);

  async function reset(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    const { error } = await supabase.rpc("admin_reset_demo_data", { p_confirm: confirm.trim(), p_reason: reason });
    setBusy(false);
    if (error) return feedback.fail(error);
    feedback.ok(d.done);
    setConfirm("");
    setReason("");
  }

  return (
    <section className={card} aria-labelledby="demo-heading">
      <h2 id="demo-heading" className="text-xl font-bold text-sea-900">{d.title}</h2>
      {environment === "live" ? (
        <p className="mt-2 text-slate-600">{d.liveNotice}</p>
      ) : (
        <form onSubmit={reset} className="mt-2 max-w-xl space-y-3">
          <p className="text-sm text-slate-600">{d.intro}</p>
          <label className="block">
            <span className="text-sm font-medium">{d.typeToConfirm}</span>
            <input value={confirm} onChange={(e) => setConfirm(e.target.value)} className={inputClass + " font-mono"} autoComplete="off" spellCheck={false} />
          </label>
          <ReasonField t={t} id="demo-reason" value={reason} onChange={setReason} />
          <button type="submit" className={buttonPrimary} disabled={busy || confirm.trim() !== "reset demo" || !isValidReason(reason)}>{d.reset}</button>
          {feedback.node}
        </form>
      )}
    </section>
  );
}
