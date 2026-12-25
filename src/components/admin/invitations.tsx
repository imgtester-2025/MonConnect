"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { buttonPrimary, buttonSecondary, card, formatDate, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import type { LaunchStage } from "@/lib/admin/access";
import { format, locales, type Locale } from "@/lib/i18n";
import { invitationState, inviteLink } from "@/lib/invitations";
import { basePath } from "@/lib/routes";
import { invitationOnly } from "@/lib/site-state";

interface Invitation {
  id: string;
  label: string | null;
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
}

/** Makes one-use links for businesses to join with before the public launch. */
export function Invitations({ stage }: { stage: LaunchStage }) {
  const { supabase, t, locale } = useAdmin();
  const i = t.admin.launch.invitations;
  const feedback = useFeedback(t);
  const [rows, setRows] = useState<Invitation[] | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ name: string; token: string; expires: string } | null>(null);
  const [copied, setCopied] = useState<Locale | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("beta_invitations")
      .select("id, label, created_at, expires_at, accepted_at, revoked_at").order("created_at", { ascending: false }).limit(200);
    if (error) return feedback.fail(error);
    setRows((data ?? []) as Invitation[]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => void load(), [load]);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    feedback.clear();
    setBusy(true);
    const { data, error } = await supabase.rpc("admin_create_invitation", { p_label: name });
    setBusy(false);
    if (error) return feedback.fail(error);
    const { token, expires_at } = data as { token: string; expires_at: string };
    setMade({ name: name.trim(), token, expires: expires_at });
    setCopied(null);
    setName("");
    await load();
  }

  async function revoke(id: string) {
    setBusy(true);
    const { error } = await supabase.rpc("admin_revoke_invitation", { p_id: id });
    setBusy(false);
    if (error) return feedback.fail(error);
    feedback.ok(i.cancelled);
    setMade(null);
    await load();
  }

  return (
    <section className={card} aria-labelledby="invitations-heading" data-invitations>
      <h2 id="invitations-heading" className="text-xl font-bold text-sea-900">{i.title}</h2>
      <p className="mt-1 max-w-3xl text-sm text-slate-600">{i.intro}</p>
      {!invitationOnly(stage) && <p className="mt-2 text-sm font-semibold text-sea-900">{stage === "demo" ? i.notYet : i.notNeeded}</p>}
      {invitationOnly(stage) && (
        <form onSubmit={create} className="mt-4 flex flex-wrap items-end gap-3">
          <label className="block min-w-[min(16rem,100%)] flex-1 text-sm font-medium">{i.name}
            <input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={120} className={inputClass} autoComplete="off" />
          </label>
          <button type="submit" className={buttonPrimary} disabled={busy || name.trim().length < 2}>{i.create}</button>
        </form>
      )}
      {made && (
        <div className="mt-4 rounded-md bg-teal-100 p-4 text-sm" data-invitation-made>
          <p className="font-semibold text-sea-900">{format(i.made, { name: made.name, date: formatDate(made.expires, locale) })}</p>
          <ul className="mt-2 space-y-3">
            {locales.map((l) => {
              const link = inviteLink(window.location.origin + basePath, l, made.token);
              return (
                <li key={l}>
                  <p className="font-medium">{i.languages[l]}</p>
                  <p className="break-all font-mono text-xs">{link}</p>
                  <button type="button" className={`${buttonSecondary} mt-1`} onClick={async () => {
                    await navigator.clipboard.writeText(link);
                    setCopied(l);
                  }}>{copied === l ? i.copied : i.copy}</button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {feedback.node}
      {rows === null ? <p className="mt-3 text-slate-600">{t.admin.common.loading}</p> : rows.length === 0 ? <p className="mt-3 text-slate-600">{i.none}</p> : (
        <ul className="mt-4 divide-y divide-slate-100 text-sm">
          {rows.map((r) => {
            const state = invitationState(r);
            return (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2" data-invitation-state={state}>
                <span><span className="font-semibold">{r.label}</span> · {format(i.states[state], { date: formatDate(r.accepted_at ?? r.revoked_at ?? r.expires_at, locale) })}</span>
                {state === "unused" && <button type="button" className={buttonSecondary} disabled={busy} onClick={() => void revoke(r.id)}>{i.cancel}</button>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
