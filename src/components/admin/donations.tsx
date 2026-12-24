"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { buttonSecondary, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { refreshSiteState, useSiteState } from "@/components/site-state";
import { format } from "@/lib/i18n";
import { href, withBase } from "@/lib/routes";

export const DONATIONS_FLAG = "donations.open";

/** Sets a year's charity up for card donations, and opens or closes the donation page. */
export function DonationsAdmin({ year, numbered, agreed }: { year: number; numbered: boolean; agreed: boolean }) {
  const { supabase, t, locale } = useAdmin();
  const a = t.donations.admin;
  const feedback = useFeedback(t);
  const page = useSiteState().donations;
  const [flag, setFlag] = useState<boolean | null>(null);
  const [ready, setReady] = useState(false);
  const [link, setLink] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [f, account] = await Promise.all([
      supabase.from("feature_flags").select("enabled").eq("key", DONATIONS_FLAG).maybeSingle(),
      supabase.from("donation_accounts").select("ready").eq("charity_year", year).maybeSingle(),
      refreshSiteState(),
    ]);
    setFlag(Boolean(f.data?.enabled));
    setReady(Boolean(account.data?.ready));
  }, [supabase, year]);
  // A saved change to the charity can undo the agreement and the Stripe account, so look again.
  useEffect(() => {
    setLink(null);
    void load();
  }, [load, numbered, agreed]);

  async function getLink() {
    const { data, error } = await supabase.rpc("admin_donation_setup", { p_year: year });
    if (error) return feedback.fail(error);
    setLink(`${window.location.origin}${withBase(href(locale, "donate/setup"))}?k=${data}`);
    void load();
  }

  const steps = [[a.steps.charity, numbered], [a.steps.agreed, agreed], [a.steps.stripe, ready]] as const;
  return (
    <div className="mt-3 rounded-lg border border-slate-200 p-3" data-donations-admin>
      <h3 className="font-bold text-sea-900">{format(a.title, { year })}</h3>
      <p className="mt-1 text-sm text-slate-600">{a.intro}</p>
      <ul className="mt-3 space-y-1 text-sm">
        {steps.map(([label, done]) => (
          <li key={label} className="flex items-center gap-2">
            <span className={`w-28 shrink-0 rounded-full px-2 py-0.5 text-center text-xs font-semibold ${done ? "bg-teal-100 text-teal-700" : "bg-amber-50 text-amber-950"}`}>{done ? a.done : a.todo}</span>
            {label}
          </li>
        ))}
      </ul>
      <button type="button" className={`${buttonSecondary} mt-3`} disabled={!numbered || !agreed} onClick={getLink}>{a.getLink}</button>
      {link && (
        <label className="mt-2 block text-sm font-medium">
          {a.linkHelp}
          <input readOnly value={link} onFocus={(e) => e.target.select()} className={`${inputClass} font-mono text-xs`} />
        </label>
      )}
      {flag !== null && (
        <label className="mt-4 flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={flag} onChange={async (e) => {
            // Read before awaiting: React resets a controlled checkbox until the reload.
            const next = e.target.checked;
            const { error } = await supabase.from("feature_flags").update({ enabled: next }).eq("key", DONATIONS_FLAG);
            if (error) return feedback.fail(error);
            feedback.ok(next ? a.on : a.off);
            await load();
          }} />
          {a.toggle}
        </label>
      )}
      <p className="mt-1 text-sm text-slate-700">
        {page?.charity ? a.open : flag ? a.onButWaiting : a.closed}{" "}
        <Link href={href(locale, "donate")} className="font-semibold text-teal-700 underline">{a.view}</Link>
      </p>
      {feedback.node}
    </div>
  );
}
