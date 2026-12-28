"use client";

import { useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { buttonSecondary, ReasonField, useFeedback } from "@/components/admin/ui";
import { isValidReason } from "@/lib/admin/access";
import { filesByBucket, type MemberDeletion } from "@/lib/admin/member-deletion";
import { format } from "@/lib/i18n";

const buttonDanger = "rounded-md bg-alert-700 px-3 py-2.5 sm:py-1.5 text-sm font-semibold text-white disabled:opacity-50";

/** Deletes an account for good: shows whose it is and what goes, then asks for a reason and one more press. */
export function DeleteMember({ member, onDeleted }: { member: { id: string; display_name: string; email: string | null }; onDeleted: () => void }) {
  const { supabase, t } = useAdmin();
  const d = t.admin.members.remove;
  const [shown, setShown] = useState<MemberDeletion | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const feedback = useFeedback(t);

  async function look() {
    const { data, error } = await supabase.rpc("admin_member_deletion", { p_user: member.id });
    if (error) throw error;
    return data as MemberDeletion;
  }

  async function open() {
    setBusy(true);
    feedback.clear();
    try {
      setShown(await look());
    } catch (error) {
      feedback.fail(error);
    }
    setBusy(false);
  }

  async function remove() {
    setBusy(true);
    feedback.clear();
    try {
      // Looked up again, because files go first and can't be brought back if the account turns out to be blocked.
      const now = await look();
      setShown(now);
      if (now.blocks.length === 0) {
        for (const { bucket, names } of filesByBucket(now.files)) {
          const { error } = await supabase.storage.from(bucket).remove(names);
          if (error) throw error;
        }
        const { error } = await supabase.rpc("admin_delete_member", { p_user: member.id, p_reason: reason });
        if (error) throw error;
        onDeleted();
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
        <h3 className="font-semibold">{d.title}</h3>
        <button type="button" className={`${buttonSecondary} mt-2 text-alert-700`} disabled={busy} onClick={() => void open()}>{d.open}</button>
        {feedback.node}
      </div>
    );
  }

  const cancel = <button type="button" className={buttonSecondary} disabled={busy} onClick={() => setShown(null)}>{t.support.cancel}</button>;
  if (shown.blocks.length > 0) {
    return (
      <section className="space-y-3 rounded-lg border border-alert-700 p-3" aria-labelledby="delete-member">
        <h3 id="delete-member" className="break-words font-semibold">{format(d.blocked, { name: member.display_name })}</h3>
        <ul className="list-disc space-y-1 pl-5 text-sm" role="alert">
          {shown.blocks.map((b) => <li key={b}>{d.blocks[b]}</li>)}
        </ul>
        {cancel}
      </section>
    );
  }

  const counts = ([["posts", shown.posts], ["reviews", shown.reviews], ["messages", shown.messages], ["files", shown.files.length]] as const).filter(([, n]) => n > 0);
  return (
    <form className="space-y-3 rounded-lg border border-alert-700 p-3" aria-labelledby="delete-member" onSubmit={(e) => { e.preventDefault(); void remove(); }}>
      <h3 id="delete-member" className="break-words font-semibold text-alert-700">{format(d.confirm, { name: member.display_name })}</h3>
      {member.email && <p className="break-all text-sm font-medium">{member.email}</p>}
      <p className="text-sm">{d.goes}</p>
      <ul className="list-disc space-y-1 pl-5 text-sm">
        {counts.map(([key, count]) => <li key={key}>{format(d[key], { count })}</li>)}
        {shown.businesses.map((name, i) => <li key={i} className="break-words">{format(d.business, { name })}</li>)}
        <li>{d.rest}</li>
      </ul>
      <p className="text-sm">{d.stays}</p>
      <p className="text-sm">{d.ban}</p>
      <ReasonField t={t} id="delete-reason" value={reason} onChange={setReason} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={`${buttonDanger} max-w-full break-words`} disabled={busy || !isValidReason(reason)}>
          {busy ? d.busy : format(d.button, { name: member.display_name })}
        </button>
        {cancel}
      </div>
      {feedback.node}
    </form>
  );
}
