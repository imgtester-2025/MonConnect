"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { buttonSecondary, card, formatDate, ReasonField, useFeedback } from "@/components/admin/ui";
import { inputClass } from "@/components/auth/field";
import { isValidReason } from "@/lib/admin/access";
import { format } from "@/lib/i18n";
import type { ReviewStatus, ReviewTarget } from "@/lib/reviews";

interface Row {
  id: string;
  target: ReviewTarget;
  target_name: string | null;
  rating: number;
  title: string | null;
  body: string | null;
  status: ReviewStatus;
  flags: string[];
  created_at: string;
  author: string | null;
  moderation_note: string | null;
  reports: number;
  response: string | null;
}

/** Staff list of reviews with remove, restore and hide-response actions. */
export function AdminReviews() {
  const { supabase, t } = useAdmin();
  const a = t.admin.reviews;
  const feedback = useFeedback(t);
  const [status, setStatus] = useState<ReviewStatus | "">("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_reviews", { p_status: status || null, p_limit: 100 });
    if (error) return feedback.fail(error);
    setRows(data as Row[]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, status]);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <div className="space-y-4">
      <p className="text-slate-700">{a.intro}</p>
      <label className="block max-w-xs text-sm font-medium">{a.filter}
        <select className={inputClass} value={status} onChange={(e) => setStatus(e.target.value as ReviewStatus | "")}>
          <option value="">{a.all}</option>
          {(Object.keys(a.statuses) as ReviewStatus[]).map((s) => <option key={s} value={s}>{a.statuses[s]}</option>)}
        </select>
      </label>
      {feedback.node}
      {rows && rows.length === 0 && <p className="text-slate-600">{a.none}</p>}
      <ul className="space-y-3">{rows?.map((r) => <ReviewCard key={r.id} row={r} onChanged={load} />)}</ul>
    </div>
  );
}

function ReviewCard({ row, onChanged }: { row: Row; onChanged: () => void }) {
  const { supabase, t, locale } = useAdmin();
  const a = t.admin.reviews;
  const feedback = useFeedback(t);
  const [note, setNote] = useState("");
  async function run(fn: string, args: Record<string, unknown>) {
    const { error } = await supabase.rpc(fn, args);
    if (error) return feedback.fail(error);
    feedback.ok(a.done);
    setNote("");
    onChanged();
  }
  return (
    <li className={card} data-admin-review={row.status}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold">{a.targets[row.target]}: {row.target_name ?? "—"} · {row.rating}/5</p>
        <span className="text-xs text-slate-500">{formatDate(row.created_at, locale)} · {a.statuses[row.status]}</span>
      </div>
      <p className="text-sm text-slate-600">{format(a.by, { author: row.author ?? t.market.inbox.deletedMember })}{row.reports > 0 && <> · <span className="font-semibold text-alert-700">{format(a.reports, { count: row.reports })}</span></>}</p>
      {(row.title || row.body) && <p className="mt-2 whitespace-pre-wrap rounded bg-slate-50 p-2 text-sm">{[row.title, row.body].filter(Boolean).join("\n")}</p>}
      {row.flags.length > 0 && <p className="mt-1 text-sm"><span className="font-medium">{a.flags}:</span> {row.flags.join(", ")}</p>}
      {row.response && <p className="mt-1 text-sm"><span className="font-medium">{a.response}:</span> {row.response}</p>}
      {row.moderation_note && <p className="mt-1 text-sm text-slate-600">{row.moderation_note}</p>}
      <div className="mt-3 space-y-2">
        <ReasonField t={t} id={`rv-${row.id}`} value={note} onChange={setNote} />
        <div className="flex flex-wrap gap-2">
          {row.status === "removed"
            ? <button type="button" className={buttonSecondary} disabled={!isValidReason(note)} onClick={() => run("moderation_set_review", { p_review: row.id, p_remove: false, p_reason: note })}>{a.restore}</button>
            : <button type="button" className={buttonSecondary} disabled={!isValidReason(note)} onClick={() => run("moderation_set_review", { p_review: row.id, p_remove: true, p_reason: note })}>{a.remove}</button>}
          {row.response && <button type="button" className={buttonSecondary} disabled={!isValidReason(note)} onClick={() => run("moderation_hide_response", { p_review: row.id, p_reason: note })}>{a.hideResponse}</button>}
        </div>
      </div>
      {feedback.node}
    </li>
  );
}
