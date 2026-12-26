"use client";

import { useEffect, useState } from "react";
import { buttonPrimary, buttonSecondary } from "@/components/admin/ui";
import type { Dictionary } from "@/lib/i18n";
import { parseOperator } from "@/lib/operator";
import { getSupabase } from "@/lib/supabase/client";

export function UnclaimedBadge({ t }: { t: Dictionary }) {
  return <span data-unclaimed className="rounded bg-slate-200 px-1.5 py-0.5 text-xs font-semibold text-slate-800">{t.listings.badge}</span>;
}

/** Credits the open data behind entries that businesses haven't claimed. Both licences ask for it. */
export function ListingSources({ t, only }: { t: Dictionary; only?: string | null }) {
  const s = t.listings;
  const link = "underline hover:text-teal-700";
  const osm = <a className={link} href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">{s.sources.openstreetmap}</a>;
  const fsa = <a className={link} href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/" target="_blank" rel="noopener noreferrer">{s.sources.fsa}</a>;
  return <>{s.sourcesLabel} {only === "OpenStreetMap" ? osm : only === "Food Standards Agency" ? fsa : <>{osm}; {fsa}</>}.</>;
}

/** While accounts need an invitation: how to ask for one, instead of a sign-in that would lead nowhere. */
export function ClaimByInvitation({ t, businessName }: { t: Dictionary; businessName: string }) {
  const c = t.listings.claim;
  const [email, setEmail] = useState<string | null>(null);
  useEffect(() => {
    void getSupabase()?.from("site_settings").select("value").eq("key", "legal.operator").maybeSingle()
      .then(({ data }) => setEmail(parseOperator(data?.value).email || null));
  }, []);
  return (
    <section className="space-y-2 rounded-xl bg-white p-5 text-sm shadow-sm" data-claim="invitation">
      <h2 className="text-lg font-bold text-sea-900">{c.title}</h2>
      <p>{c.intro}</p>
      {email
        ? <p>{c.invitation} <a className="break-all font-semibold text-teal-700 underline" href={`mailto:${email}?subject=${encodeURIComponent(businessName)}`}>{email}</a></p>
        : <p>{c.invitationSoon}</p>}
    </section>
  );
}

const reasons = ["owner", "closed", "wrong"] as const;

/** Lets anyone ask for an unclaimed entry to come down, without an account and without saying who they are. */
export function RemoveListing({ slug, t }: { slug: string; t: Dictionary }) {
  const r = t.listings.remove;
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<(typeof reasons)[number] | null>(null);
  const [state, setState] = useState<"idle" | "sending" | "hidden" | "waiting" | "failed">("idle");

  async function send() {
    const supabase = getSupabase();
    if (!supabase || !reason) return;
    setState("sending");
    const { data, error } = await supabase.rpc("business_listing_request", { p_slug: slug, p_reason: reason });
    setState(error ? "failed" : data === "hidden" ? "hidden" : "waiting");
  }

  if (state === "hidden" || state === "waiting") {
    return <p role="status" className="rounded-xl bg-teal-100 p-4 text-sm text-teal-800" data-remove={state}>{r[state]}</p>;
  }
  if (!open) return <button type="button" className={buttonSecondary} onClick={() => setOpen(true)}>{r.open}</button>;
  return (
    <form className="space-y-3 rounded-xl bg-white p-5 text-sm shadow-sm" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <fieldset className="space-y-2">
        <legend className="text-lg font-bold text-sea-900">{r.title}</legend>
        <p>{r.intro}</p>
        {reasons.map((key) => (
          <label key={key} className="flex items-start gap-2">
            <input type="radio" name="listing-reason" className="mt-1" checked={reason === key} onChange={() => setReason(key)} />
            {r.reasons[key]}
          </label>
        ))}
      </fieldset>
      <div className="flex gap-2">
        <button type="submit" className={buttonPrimary} disabled={!reason || state === "sending"}>{r.send}</button>
        <button type="button" className={buttonSecondary} onClick={() => setOpen(false)}>{r.cancel}</button>
      </div>
      {state === "failed" && <p role="alert" className="text-alert-700">{r.failed}</p>}
    </form>
  );
}
