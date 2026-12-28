"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { buttonSecondary, formatDate, useFeedback } from "@/components/admin/ui";
import { format } from "@/lib/i18n";
import { byLabel } from "@/lib/sort";

interface AuditRow {
  id: number;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  before_data: Record<string, unknown> | null;
  after_data: Record<string, unknown> | null;
  reason: string | null;
  created_at: string;
}

const PAGE = 50;
const entityTypes = ["user_roles", "user_moderation_settings", "signup_approvals", "launch_state", "site_settings", "feature_flags", "categories", "translations", "organisation_members"];

/** Lists only the fields that changed, so entries are readable at a glance. */
function changes(row: AuditRow): string {
  const before = row.before_data ?? {};
  const after = row.after_data ?? {};
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const ignore = new Set(["updated_at", "changed_at"]);
  return [...keys]
    .filter((k) => !ignore.has(k) && JSON.stringify(before[k]) !== JSON.stringify(after[k]))
    .map((k) => `${k}: ${JSON.stringify(before[k] ?? null)} → ${JSON.stringify(after[k] ?? null)}`)
    .join("; ");
}

export function AdminAudit() {
  const { supabase, t, locale } = useAdmin();
  const au = t.admin.audit;
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [entity, setEntity] = useState("");
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const feedback = useFeedback(t);

  const load = useCallback(async () => {
    let q = supabase.from("audit_logs").select("*", { count: "exact" }).order("id", { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1);
    if (entity) q = q.eq("entity_type", entity);
    const { data, error, count } = await q;
    if (error) return feedback.fail(error);
    setRows(data as AuditRow[]);
    setTotal(count ?? 0);
    const ids = [...new Set((data as AuditRow[]).map((r) => r.actor_id).filter(Boolean))] as string[];
    if (ids.length) {
      const { data: profiles } = await supabase.from("profiles").select("id, display_name").in("id", ids);
      setNames(Object.fromEntries((profiles ?? []).map((p) => [p.id, p.display_name])));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, entity, page]);
  useEffect(() => void load(), [load]);

  const pages = Math.max(1, Math.ceil(total / PAGE));

  return (
    <div>
      <label className="flex items-center gap-2 text-sm">
        {au.filterEntity}
        <select value={entity} onChange={(e) => { setPage(0); setEntity(e.target.value); }} className="rounded border border-slate-300 px-2 py-1">
          <option value="">{au.all}</option>
          {byLabel(entityTypes, (e) => e, locale).map((e) => <option key={e} value={e}>{e}</option>)}
        </select>
      </label>
      {feedback.node}
      <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="admin-rows min-w-full text-left text-sm">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              <th scope="col" className="px-3 py-2">{au.when}</th>
              <th scope="col" className="px-3 py-2">{au.actor}</th>
              <th scope="col" className="px-3 py-2">{au.action}</th>
              <th scope="col" className="px-3 py-2">{au.entity}</th>
              <th scope="col" className="px-3 py-2">{au.reason}</th>
              <th scope="col" className="px-3 py-2">{au.changes}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 align-top">
            {rows?.map((r) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap px-3 py-2 max-sm:font-semibold">{formatDate(r.created_at, locale)}</td>
                <td data-label={au.actor} className="px-3 py-2">{r.actor_id ? names[r.actor_id] ?? r.actor_id.slice(0, 8) : au.system}</td>
                <td data-label={au.action} className="px-3 py-2">{r.action}</td>
                <td data-label={au.entity} className="px-3 py-2"><code className="text-xs">{r.entity_type}</code></td>
                <td data-label={au.reason} className="px-3 py-2">{r.reason}</td>
                <td data-label={au.changes} className="max-w-md break-words px-3 py-2 font-mono text-xs">{changes(r)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows && rows.length === 0 && <p className="p-4 text-slate-600">{au.empty}</p>}
      </div>
      <div className="mt-3 flex items-center gap-3 text-sm">
        <button type="button" className={buttonSecondary} disabled={page === 0} onClick={() => setPage((p) => p - 1)}>{t.admin.common.previous}</button>
        <span>{format(t.admin.common.pageOf, { page: page + 1, pages })}</span>
        <button type="button" className={buttonSecondary} disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>{t.admin.common.next}</button>
      </div>
    </div>
  );
}
