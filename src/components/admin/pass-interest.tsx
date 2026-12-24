"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { buttonSecondary, card, formatDate, useFeedback } from "@/components/admin/ui";
import { businessHref, DirectoryStatusBadge } from "@/components/business/shared";
import type { DirectoryStatus } from "@/lib/business/model";
import { format } from "@/lib/i18n";

interface Row {
  id: string; name: string; slug: string; status: DirectoryStatus; idea: string | null;
  registered_at: string; contacted_at: string | null; telephone: string | null; email: string | null; has_offer: boolean;
}

/** Businesses that registered interest in the Puffin Card, those still to contact first. */
export function AdminCardInterest() {
  const { supabase, t, locale } = useAdmin();
  const a = t.pass.admin.interest;
  const feedback = useFeedback(t);
  const [rows, setRows] = useState<Row[] | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("admin_pass_interest");
    if (error) return feedback.fail(error);
    setRows(data as Row[]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);
  useEffect(() => void load(), [load]);

  async function mark(row: Row) {
    const { error } = await supabase.rpc("admin_pass_interest_contacted", { p_org: row.id, p_contacted: !row.contacted_at });
    if (error) feedback.fail(error);
    else feedback.ok(t.admin.common.saved);
    await load();
  }

  return (
    <section className={card} aria-labelledby="partners-heading" data-admin-card-interest>
      <h2 id="partners-heading" className="scroll-mt-24 text-lg font-bold text-sea-900">{a.title}</h2>
      <p className="text-sm text-slate-600">{a.intro}</p>
      {rows && (rows.length === 0 ? <p className="mt-3 text-slate-600">{a.none}</p> : (
        <>
          <p className="mt-3 font-semibold">{format(a.count, { total: rows.length, waiting: rows.filter((r) => !r.contacted_at).length })}</p>
          <ul className="mt-2 divide-y divide-slate-100">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="min-w-0 flex-1 basis-64 space-y-1 text-sm">
                  <p className="flex flex-wrap items-center gap-2 text-base">
                    <Link href={businessHref(locale, r.slug)} className="font-semibold text-teal-700 underline">{r.name}</Link>
                    <DirectoryStatusBadge t={t} status={r.status} />
                  </p>
                  {r.idea && <p>{format(a.idea, { idea: r.idea })}</p>}
                  <p className="flex flex-wrap gap-x-4 gap-y-1">
                    {r.email && <a href={`mailto:${r.email}`} className="break-all text-teal-700 underline">{r.email}</a>}
                    {r.telephone && <a href={`tel:${r.telephone.replace(/[^\d+]/g, "")}`} className="text-teal-700 underline">{r.telephone}</a>}
                  </p>
                  <p className="text-slate-600">
                    {format(a.registered, { date: formatDate(r.registered_at, locale) })}
                    {r.contacted_at && ` · ${format(a.contacted, { date: formatDate(r.contacted_at, locale) })}`}
                    {r.has_offer && ` · ${a.hasOffer}`}
                  </p>
                </div>
                <button type="button" className={buttonSecondary} onClick={() => void mark(r)}>{r.contacted_at ? a.markWaiting : a.markContacted}</button>
              </li>
            ))}
          </ul>
        </>
      ))}
      {feedback.node}
    </section>
  );
}
