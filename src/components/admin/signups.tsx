"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { ToolLink } from "@/components/admin/tool-link";
import { ADMIN_CHANGED, buttonPrimary, buttonSecondary, card, formatDate, ReasonField, useFeedback } from "@/components/admin/ui";
import { isValidReason } from "@/lib/admin/access";
import { format } from "@/lib/i18n";

export const SIGNUP_FLAG = "signups.approval";
export const EMAIL_APPROVAL_FLAG = "signups.email_approval";
export type SignupHold = "waiting" | "declined";

interface Signup {
  id: string;
  display_name: string;
  /** Administrators only. */
  email: string | null;
  locality_en: string | null;
  locality_cy: string | null;
  created_at: string;
  /** Approved themselves with an emailed code, and nobody on the team has authenticated them yet. */
  by_email?: boolean;
}
interface SignupList {
  total: number;
  unconfirmed: number;
  rows: Signup[];
}

/** New members waiting to be let in, the longest wait first. */
export function Signups() {
  const { supabase, t, locale, isAdmin } = useAdmin();
  const s = t.admin.members.signup;
  const [list, setList] = useState<SignupList | null>(null);
  const [on, setOn] = useState<boolean | null>(null);
  const [byEmail, setByEmail] = useState(false);
  const feedback = useFeedback(t);

  const load = useCallback(async () => {
    const [signups, flags] = await Promise.all([
      supabase.rpc("admin_signups"),
      supabase.from("feature_flags").select("key, enabled").in("key", [SIGNUP_FLAG, EMAIL_APPROVAL_FLAG]),
    ]);
    if (signups.error) return feedback.fail(signups.error);
    setList(signups.data as SignupList | null);
    const flag = (key: string) => flags.data?.find((f) => f.key === key)?.enabled;
    setOn(flag(SIGNUP_FLAG) ?? null);
    setByEmail(flag(EMAIL_APPROVAL_FLAG) ?? false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => {
    void load();
    const onChange = () => void load();
    window.addEventListener(ADMIN_CHANGED, onChange);
    return () => window.removeEventListener(ADMIN_CHANGED, onChange);
  }, [load]);

  const rows = list?.rows ?? [];
  return (
    <div className="space-y-4" data-signups={list?.total}>
      <div className="max-w-prose space-y-2 text-slate-700">
        <p>{on === false ? s.off : byEmail ? s.byEmail : s.intro}</p>
        {isAdmin && <p><ToolLink to="settings" tool="switches" className="font-semibold text-teal-700 underline">{s.change}</ToolLink></p>}
      </div>
      {feedback.node}
      {!list && <p className="text-slate-600">{t.admin.common.loading}</p>}
      {list && rows.length === 0 && <p className={card}>{s.none}</p>}
      <ul className="grid gap-3 lg:grid-cols-2">
        {rows.map((r) => (
          <li key={r.id} className={`${card} space-y-3`}>
            <div>
              <h2 className="break-words text-lg font-bold text-sea-900">{r.display_name}</h2>
              {r.email && <p className="break-all text-sm text-slate-700">{r.email}</p>}
              {r.locality_en && <p className="text-sm text-slate-600">{locale === "cy" ? r.locality_cy : r.locality_en}</p>}
              <p className="text-sm text-slate-600">{format(s.joined, { date: formatDate(r.created_at, locale) })}</p>
            </div>
            {r.by_email && <p className="text-sm text-slate-700">{s.codeOnly}</p>}
            <DecideSignup member={r} state={r.by_email ? "code" : "waiting"} onDecided={(approved) => {
              feedback.ok(format(r.by_email ? s.authenticated : approved ? s.approved : s.declined, { name: r.display_name }));
            }} />
          </li>
        ))}
      </ul>
      {list && list.total > rows.length && <p className="text-sm text-slate-600">{format(s.more, { shown: rows.length, total: list.total })}</p>}
      {list && list.unconfirmed > 0 && <p className="text-sm text-slate-600">{format(s.unconfirmed, { count: list.unconfirmed })}</p>}
    </div>
  );
}

/** Lets someone in, or turns them down with a reason they will see. Someone turned down can still be let in. */
export function DecideSignup({ member, state, onDecided }: {
  member: { id: string; display_name: string }; state: SignupHold | "code"; onDecided: (approved: boolean) => void;
}) {
  const { supabase, t } = useAdmin();
  const s = t.admin.members.signup;
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const feedback = useFeedback(t);

  async function decide(approve: boolean) {
    setBusy(true);
    const { error } = await supabase.rpc("admin_decide_signup", { p_user: member.id, p_approve: approve, p_reason: approve ? null : reason });
    setBusy(false);
    if (error) return feedback.fail(error);
    onDecided(approve);
  }

  if (declining) {
    return (
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void decide(false); }}>
        <p className="font-semibold">{format(s.declineFor, { name: member.display_name })}</p>
        <p className="text-sm text-slate-600">{s.reasonSeen}</p>
        <ReasonField t={t} id={`decline-${member.id}`} value={reason} onChange={setReason} />
        <div className="flex gap-2">
          <button type="submit" className={buttonPrimary} disabled={busy || !isValidReason(reason)}>{s.decline}</button>
          <button type="button" className={buttonSecondary} onClick={() => setDeclining(false)}>{t.support.cancel}</button>
        </div>
        {feedback.node}
      </form>
    );
  }
  return (
    <div>
      <div className="flex gap-2">
        <button type="button" className={buttonPrimary} disabled={busy} onClick={() => void decide(true)} aria-label={`${state === "code" ? s.authenticate : s.approve}: ${member.display_name}`}>{state === "code" ? s.authenticate : s.approve}</button>
        {state === "waiting" && (
          <button type="button" className={buttonSecondary} disabled={busy} onClick={() => setDeclining(true)} aria-label={`${s.decline}: ${member.display_name}`}>{s.decline}</button>
        )}
      </div>
      {feedback.node}
    </div>
  );
}
