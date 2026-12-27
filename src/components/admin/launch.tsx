"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { AdminTools } from "@/components/admin/admin-tools";
import { Invitations } from "@/components/admin/invitations";
import { buttonPrimary, buttonSecondary, card, formatDate, ReasonField, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { refreshSiteState } from "@/components/site-state";
import { allowedStages, confirmationMatches, isValidReason, type Environment, type LaunchStage } from "@/lib/admin/access";
import { format } from "@/lib/i18n";
import { invitationOnly } from "@/lib/site-state";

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
    void refreshSiteState();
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
    <>
      <p className="mb-3 max-w-prose text-sm text-slate-600">{l.intro}</p>
      {feedback.node}
      <AdminTools section="launch" panels={{
        live: <LiveSwitch state={state} onChanged={load} />,
        invitations: <Invitations stage={state.stage} />,
        stage: (
          <div className="grid gap-6 lg:grid-cols-2">
            <section className={card} aria-labelledby="stage-heading">
              <h2 id="stage-heading" className="text-lg font-bold text-sea-900">{l.currentStage}: {l.stages[state.stage]}</h2>
              <p className="mt-1 text-xs text-slate-500">{formatDate(state.changed_at, locale)}</p>
              {state.environment === "demo" && <p className="mt-2 text-sm text-slate-600">{l.notLaunchedNote}</p>}
              {options.length > 0 && (
                <form onSubmit={changeStage} className="mt-4 space-y-3">
                  <p className="text-sm text-slate-600">{l.stageHelp}</p>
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
              <h2 id="maint-heading" className="text-lg font-bold text-sea-900">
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
        ),
        readiness: (
          <section className={card} aria-labelledby="ready-heading">
            <h2 id="ready-heading" className="text-lg font-bold text-sea-900">{l.readinessTitle}</h2>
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
        ),
      }} />
    </>
  );
}

type Move = "invitation" | "live" | "demo";

/** Moves the whole site between demo, invitation only and live, with the consequences spelt out before anything changes. */
function LiveSwitch({ state, onChanged }: { state: LaunchState; onChanged: () => Promise<void> }) {
  const { supabase, t } = useAdmin();
  const l = t.admin.launch.live;
  const invited = invitationOnly(state.stage);
  const now: Move = state.environment === "demo" ? "demo" : invited ? "invitation" : "live";
  const [move, setMove] = useState<Move | null>(null);
  const [confirm, setConfirm] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const feedback = useFeedback(t);
  const moves: Record<Move, { label: string; intro: string; effects: string[]; done: string }> = {
    invitation: { label: l.toInvitation, intro: l.toInvitationIntro, effects: [l.toInvitationSignUp, l.toInvitationFounders, l.searchSeparate, l.toInvitationEmail], done: l.changedToInvitation },
    live: { label: invited ? l.launch : l.toLive, intro: l.toLiveIntro, effects: [l.toLiveSignUp, l.toLiveFounders, l.searchSeparate, l.toLivePayments], done: l.changedToLive },
    demo: { label: l.toDemo, intro: l.toDemoIntro, effects: [l.toDemoSignUp, l.searchSeparate], done: l.changedToDemo },
  };
  const choices: Move[] = now === "demo" ? ["invitation", "live"] : now === "invitation" ? ["live", "demo"] : ["demo"];
  const typed = confirm.trim().toLowerCase();

  function close() {
    setMove(null);
    setConfirm("");
    setReason("");
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!move) return;
    setBusy(true);
    const { error } = move === "invitation"
      ? await supabase.rpc("admin_open_by_invitation", { p_confirm: typed, p_reason: reason })
      : move === "live" && invited
        ? await supabase.rpc("admin_set_launch_stage", { p_stage: "public_live", p_confirm: "public_live", p_reason: reason })
        : await supabase.rpc("admin_set_site_live", { p_live: move === "live", p_confirm: typed, p_reason: reason });
    setBusy(false);
    if (error) return feedback.fail(error);
    feedback.ok(moves[move].done);
    close();
    await Promise.all([onChanged(), refreshSiteState()]);
  }

  return (
    <section className={`${card} border-l-8 ${now === "live" ? "border-teal-600" : "border-sun-400"}`} aria-labelledby="live-heading" data-site-live={now}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="live-heading" className="text-lg font-bold text-sea-900">{format(l.title, { state: l[now] })}</h2>
        {!move && (
          <div className="flex flex-wrap gap-2">
            {choices.map((c, n) => (
              <button key={c} type="button" className={n === 0 && c !== "demo" ? buttonPrimary : buttonSecondary} onClick={() => { feedback.clear(); setMove(c); }}>
                {moves[c].label}
              </button>
            ))}
          </div>
        )}
      </div>
      {move && (
        <form onSubmit={submit} className="mt-4 max-w-2xl space-y-3">
          <p>{moves[move].intro}</p>
          <ul className="list-disc space-y-1 pl-5 text-slate-700">{moves[move].effects.map((e) => <li key={e}>{e}</li>)}</ul>
          <label className="block">
            <span className="text-sm font-medium">{format(l.typeToConfirm, { word: move })}</span>
            <input value={confirm} onChange={(e) => setConfirm(e.target.value)} className={inputClass + " font-mono"} autoComplete="off" autoCapitalize="none" spellCheck={false} />
          </label>
          <ReasonField t={t} id="live-reason" value={reason} onChange={setReason} />
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={buttonPrimary} disabled={busy || typed !== move || !isValidReason(reason)}>
              {moves[move].label}
            </button>
            <button type="button" className={buttonSecondary} onClick={close}>{t.admin.common.cancel}</button>
          </div>
        </form>
      )}
      {feedback.node}
    </section>
  );
}
