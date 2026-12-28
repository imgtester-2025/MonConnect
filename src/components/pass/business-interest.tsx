"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useState } from "react";
import { inputClass, Notice } from "@/components/auth/field";
import { buttonPrimary, buttonSecondary } from "@/components/admin/ui";
import type { OrgContext } from "@/components/business/dashboard";
import { PassCard } from "@/components/pass/pass-card";
import { useSiteState } from "@/components/site-state";
import { errorText } from "@/lib/admin/access";
import { format, type Dictionary } from "@/lib/i18n";
import { longDate } from "@/lib/pass";
import { getSupabase } from "@/lib/supabase/client";

/** Registers or withdraws a business's interest. Returns the error, or null. */
export async function setCardInterest(supabase: SupabaseClient, org: string, interested: boolean, idea = ""): Promise<unknown> {
  const { error } = await supabase.rpc("pass_interest_set", { p_org: org, p_interested: interested, p_idea: idea.trim() || null });
  return error;
}

interface Invitation { open: boolean; percent: number; months: number }

/** Whether businesses are being invited (never while the card section is switched off), and the partner discount administrators have set. */
function useInvitation(): Invitation | null {
  const supabase = getSupabase();
  const [state, setState] = useState<Invitation | null>(null);
  useEffect(() => {
    if (!supabase) return;
    void Promise.all([
      supabase.from("feature_flags").select("key, enabled").in("key", ["pass.business_interest", "module.puffin_card"]),
      supabase.from("site_settings").select("key, value").in("key", ["pass.partner_discount_percent", "pass.partner_discount_months"]),
    ]).then(([flags, settings]) => {
      const on = (key: string) => flags.data?.find((f) => f.key === key)?.enabled ?? false;
      const value = (key: string) => Number(settings.data?.find((s) => s.key === key)?.value ?? 0);
      setState({
        open: on("module.puffin_card") && on("pass.business_interest"),
        percent: value("pass.partner_discount_percent"),
        months: value("pass.partner_discount_months"),
      });
    });
  }, [supabase]);
  return state;
}

function Proposal({ t, invitation }: { t: Dictionary; invitation: Invitation }) {
  const { puffinCard } = useSiteState();
  const i = t.pass.interest;
  return (
    <div className="grid items-start gap-5 sm:grid-cols-[1fr_13rem]">
      <div className="space-y-3 text-slate-800">
        <p>{i.intro}</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>{i.free}</li>
          <li>{i.scan}</li>
          <li>{i.seen}</li>
          <li>{i.visits}</li>
          {invitation.percent > 0 && invitation.months > 0 && (
            <li data-card-interest-discount>{format(i.discount, { percent: invitation.percent, months: invitation.months })}</li>
          )}
        </ul>
        <p className="font-semibold">{puffinCard ? i.open : i.notOpen}</p>
      </div>
      <div aria-hidden="true" className="mx-auto w-full max-w-52">
        <PassCard design="puffin_island" name={t.pass.sampleName} detail={format(t.pass.validTo, { date: "…" })} chip={t.pass.sampleChip}
          label="" className="w-full drop-shadow-md" />
      </div>
    </div>
  );
}

function IdeaField({ t, value, onChange }: { t: Dictionary; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block text-sm font-medium">{t.pass.interest.idea}
      <input className={inputClass} value={value} onChange={(e) => onChange(e.target.value)} maxLength={200} aria-describedby="card-idea-hint" />
      <span id="card-idea-hint" className="mt-0.5 block text-xs font-normal text-slate-600">{t.pass.business.offerTitleHint}</span>
    </label>
  );
}

export interface CardInterestChoice { interested: boolean; idea: string }

/** The proposal inside the new business form. Interest is registered once the business exists. */
export function CardInterestSignUp({ t, value, onChange }: {
  t: Dictionary; value: CardInterestChoice; onChange: (v: CardInterestChoice) => void;
}) {
  const invitation = useInvitation();
  const i = t.pass.interest;
  if (!invitation?.open) return null;
  return (
    <fieldset className="space-y-4 rounded-xl bg-sand-100 p-4" data-card-interest-sign-up>
      <legend className="float-left mb-2 w-full text-lg font-bold text-sea-900">{i.title}</legend>
      <div className="clear-both"><Proposal t={t} invitation={invitation} /></div>
      <label className="flex items-start gap-2 font-medium text-slate-800">
        <input type="checkbox" className="mt-1" checked={value.interested} aria-describedby="card-interest-hint"
          onChange={(e) => onChange({ ...value, interested: e.target.checked })} />
        {i.ask}
      </label>
      <p id="card-interest-hint" className="text-sm text-slate-700">{i.hint}</p>
      {value.interested && <IdeaField t={t} value={value.idea} onChange={(idea) => onChange({ ...value, idea })} />}
    </fieldset>
  );
}

/** The same proposal on the dashboard, folded away. Hidden once the business has card offers. */
export function CardInterestPanel({ ctx }: { ctx: OrgContext }) {
  const supabase = getSupabase()!;
  const { t, locale, org } = ctx;
  const i = t.pass.interest;
  const invitation = useInvitation();
  const [row, setRow] = useState<{ offer_idea: string | null; created_at: string } | null | undefined>(undefined);
  const [hasOffers, setHasOffers] = useState(false);
  const [idea, setIdea] = useState("");
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const canManage = ctx.role !== "editor";
  const [failed] = useState(() => new URLSearchParams(window.location.search).get("card") === "failed");

  const load = useCallback(async () => {
    const [interest, offers] = await Promise.all([
      supabase.from("pass_business_interest").select("offer_idea, created_at").eq("organisation_id", org.id).maybeSingle(),
      supabase.from("pass_offers").select("id").eq("organisation_id", org.id).limit(1),
    ]);
    // Leave the panel out if we can't tell whether they've registered.
    if (interest.error) return;
    setRow(interest.data);
    setIdea(interest.data?.offer_idea ?? "");
    setHasOffers(Boolean(offers.data?.length));
  }, [supabase, org.id]);
  useEffect(() => void load(), [load]);

  if (!invitation || row === undefined || hasOffers || (!row && !invitation.open)) return null;

  async function save(interested: boolean) {
    setBusy(true);
    setStatus(null);
    const error = await setCardInterest(supabase, org.id, interested, idea);
    setBusy(false);
    if (error) return setStatus({ ok: false, text: errorText(error) });
    if (row && interested) setStatus({ ok: true, text: i.saved });
    await load();
  }

  return (
    <>
      {failed && !row && <Notice tone="error">{i.failed}</Notice>}
      <details className="group rounded-xl bg-white p-5 shadow-sm" data-card-interest={row ? "registered" : "invited"} open={failed && !row}>
        <summary className="flex cursor-pointer items-center justify-between gap-3 text-lg font-bold text-sea-900">
          {row ? i.registered : i.title}
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-slate-500 transition-transform group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5 9l7 7 7-7" /></svg>
        </summary>
        <form className="mt-4 space-y-4" onSubmit={(e) => {
          e.preventDefault();
          void save(true);
        }}>
          {row ? <p className="text-slate-800">{format(i.registeredBody, { date: longDate(row.created_at.slice(0, 10), locale) })}</p>
            : <Proposal t={t} invitation={invitation} />}
          {canManage ? (
            <>
              <IdeaField t={t} value={idea} onChange={setIdea} />
              {!row && <p className="text-sm text-slate-700">{i.hint}</p>}
              <div className="flex flex-wrap gap-2">
                <button type="submit" className={buttonPrimary} disabled={busy}>{row ? i.save : i.register}</button>
                {row && <button type="button" className={buttonSecondary} disabled={busy} onClick={() => void save(false)}>{i.withdraw}</button>}
              </div>
            </>
          ) : !row && <p className="text-sm text-slate-700">{i.managerOnly}</p>}
          {status && <p role={status.ok ? "status" : "alert"} className={`text-sm ${status.ok ? "text-teal-700" : "text-alert-700"}`}>{status.text}</p>}
        </form>
      </details>
    </>
  );
}
