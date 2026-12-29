"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import Link from "next/link";
import { useState } from "react";
import { buttonSecondary, ReasonField, useFeedback } from "@/components/admin/ui";
import { isValidReason } from "@/lib/admin/access";
import { filesByBucket } from "@/lib/admin/member-deletion";
import type { BusinessRemoval } from "@/lib/business/model";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";

/** Removes a business for good, for its owner or an administrator. Says what goes, then asks for one more press. */
export function RemoveBusiness({ supabase, business, locale, t, admin = false, onRemoved }: {
  supabase: SupabaseClient; business: { id: string; name: string }; locale: Locale; t: Dictionary;
  /** Administrators give a reason, which goes in the audit log. */
  admin?: boolean; onRemoved: () => void;
}) {
  const r = t.business.removal;
  const [shown, setShown] = useState<BusinessRemoval | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const feedback = useFeedback(t);

  async function look(step: "business_removal" | "business_removal_start") {
    const { data, error } = await supabase.rpc(step, { p_org: business.id });
    if (error) throw error;
    return data as BusinessRemoval;
  }

  async function open() {
    setBusy(true);
    feedback.clear();
    try {
      setShown(await look("business_removal"));
    } catch (error) {
      feedback.fail(error);
    }
    setBusy(false);
  }

  async function remove() {
    setBusy(true);
    feedback.clear();
    try {
      // Looked up again, because pictures go first and can't be brought back if the business turns out to be blocked.
      const now = await look("business_removal_start");
      setShown(now);
      if (now.blocks.length === 0) {
        for (const { bucket, names } of filesByBucket(now.files)) {
          const { error } = await supabase.storage.from(bucket).remove(names);
          if (error) throw error;
        }
        const { error } = await supabase.rpc("business_remove", { p_org: business.id, p_reason: admin ? reason : null });
        if (error) throw error;
        onRemoved();
        return;
      }
    } catch (error) {
      feedback.fail(error);
    }
    setBusy(false);
  }

  if (!shown) {
    return (
      <div>
        <button type="button" className={`${buttonSecondary} text-alert-700`} disabled={busy} onClick={() => void open()}>{r.open}</button>
        {feedback.node}
      </div>
    );
  }

  const cancel = <button type="button" className={buttonSecondary} disabled={busy} onClick={() => setShown(null)}>{t.support.cancel}</button>;
  if (shown.blocks.length > 0) {
    return (
      <section className="space-y-3 rounded-lg border border-alert-700 bg-white p-3" aria-labelledby="remove-business">
        <h3 id="remove-business" className="break-words font-semibold">{format(r.blocked, { name: business.name })}</h3>
        <ul className="list-disc space-y-1 pl-5 text-sm" role="alert">
          {shown.blocks.map((b) => <li key={b}>{r.blocks[b]}</li>)}
        </ul>
        {!admin && (
          <p className="text-sm">
            <Link href={`${href(locale, "account/messages")}?box=team&new=1`} className="font-semibold text-teal-700 underline">{r.askTeam}</Link>
          </p>
        )}
        {cancel}
      </section>
    );
  }

  return (
    <form className="space-y-3 rounded-lg border border-alert-700 bg-white p-3" aria-labelledby="remove-business" onSubmit={(e) => { e.preventDefault(); void remove(); }}>
      <h3 id="remove-business" className="break-words font-semibold text-alert-700">{format(r.confirm, { name: business.name })}</h3>
      <p className="text-sm">{r.goes}</p>
      <p className="text-sm">{admin ? r.listingAdmin : r.listing}</p>
      {admin && <ReasonField t={t} id="remove-reason" value={reason} onChange={setReason} />}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="max-w-full break-words rounded-md bg-alert-700 px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-50 sm:py-1.5"
          disabled={busy || (admin && !isValidReason(reason))}>
          {busy ? r.busy : r.button}
        </button>
        {cancel}
      </div>
      {feedback.node}
    </form>
  );
}
