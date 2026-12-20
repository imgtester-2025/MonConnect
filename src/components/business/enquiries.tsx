"use client";

import { useCallback, useEffect, useState } from "react";
import { inputClass } from "@/components/auth/field";
import { buttonPrimary } from "@/components/admin/ui";
import type { OrgContext } from "@/components/business/dashboard";
import { DemoBadge, fieldLabel, formatDay } from "@/components/marketplace/shared";
import { errorText } from "@/lib/admin/access";
import { has } from "@/lib/business/model";
import { format } from "@/lib/i18n";
import { getSupabase } from "@/lib/supabase/client";

interface EnquiryRow {
  id: string;
  message: string;
  reply: string | null;
  created_at: string;
  replied_at: string | null;
  origin: "genuine" | "demo";
  sender: { display_name: string } | null;
}

export function EnquiriesPanel({ ctx }: { ctx: OrgContext }) {
  const supabase = getSupabase()!;
  const [rows, setRows] = useState<EnquiryRow[] | null>(null);
  const q = ctx.t.business.enquiries;

  const load = useCallback(async () => {
    const { data } = await supabase.from("business_enquiries")
      .select("id, message, reply, created_at, replied_at, origin, sender:profiles!business_enquiries_sender_id_fkey(display_name)")
      .eq("organisation_id", ctx.org.id).order("created_at", { ascending: false }).limit(100);
    setRows((data ?? []) as unknown as EnquiryRow[]);
  }, [supabase, ctx.org.id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!rows) return <p className="text-slate-600">{ctx.t.admin.common.loading}</p>;
  return (
    <div className="space-y-4">
      {!has(ctx.ent, "enquiries") && <p className="rounded-xl bg-white p-5 text-sm shadow-sm">{q.unavailable}</p>}
      {rows.length === 0 ? (
        <p className="rounded-xl bg-white p-5 shadow-sm">{q.none}</p>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => <EnquiryItem key={r.id} row={r} ctx={ctx} onReplied={load} />)}
        </ul>
      )}
    </div>
  );
}

function EnquiryItem({ row, ctx, onReplied }: { row: EnquiryRow; ctx: OrgContext; onReplied: () => Promise<void> }) {
  const supabase = getSupabase()!;
  const [reply, setReply] = useState("");
  const [error, setError] = useState<string | null>(null);
  const q = ctx.t.business.enquiries;
  return (
    <li className="rounded-xl bg-white p-4 shadow-sm">
      <p className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
        {row.origin === "demo" && <DemoBadge t={ctx.t} />}
        <span className="font-semibold text-sea-900">{format(q.from, { name: row.sender?.display_name ?? "—" })}</span>
        <span>{format(q.received, { date: formatDay(row.created_at, ctx.locale) })}</span>
      </p>
      <p className="mt-2 whitespace-pre-wrap">{row.message}</p>
      {row.reply ? (
        <div className="mt-3 rounded-lg bg-sand-100 p-3 text-sm">
          <p className="text-xs text-slate-600">{format(q.replied, { date: formatDay(row.replied_at, ctx.locale) })}</p>
          <p className="whitespace-pre-wrap">{row.reply}</p>
        </div>
      ) : (
        <form
          className="mt-3 space-y-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const { error: err } = await supabase.rpc("business_reply_enquiry", { p_enquiry: row.id, p_reply: reply.trim() });
            if (err) return setError(errorText(err));
            await onReplied();
          }}
        >
          <label className={fieldLabel}>
            {q.reply}
            <textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={3} maxLength={2000} className={inputClass} />
          </label>
          <button type="submit" className={buttonPrimary} disabled={!reply.trim()}>{q.sendReply}</button>
          {error && <p role="alert" className="text-sm text-alert-700">{error}</p>}
        </form>
      )}
    </li>
  );
}
