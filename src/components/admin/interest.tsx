"use client";

import { useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { card, useFeedback } from "@/components/admin/ui";

interface Summary {
  total: number;
  verified: number;
  early_access: number;
  businesses: number;
  unsubscribed: number;
  by_locality: Record<string, number>;
  by_topic: Record<string, number>;
}

export function AdminInterest() {
  const { supabase, t } = useAdmin();
  const s = t.admin.interest;
  const [data, setData] = useState<Summary | null>(null);
  const feedback = useFeedback(t);

  useEffect(() => {
    supabase.rpc("admin_interest_summary").then(({ data: d, error }) => (error ? feedback.fail(error) : setData(d as Summary)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);

  if (!data) return feedback.node ?? <p className="text-slate-600">{t.admin.common.loading}</p>;

  const tiles: [string, number][] = [
    [s.total, data.total], [s.verified, data.verified], [s.earlyAccess, data.early_access],
    [s.businesses, data.businesses], [s.unsubscribed, data.unsubscribed],
  ];
  const table = (title: string, rows: Record<string, number>) => (
    <section className={card}>
      <h2 className="text-lg font-bold text-sea-900">{title}</h2>
      {Object.keys(rows).length === 0 ? <p className="mt-2 text-slate-600">{s.empty}</p> : (
        <ul className="mt-2 divide-y divide-slate-100">
          {Object.entries(rows).sort((a, b) => b[1] - a[1]).map(([k, v]) => (
            <li key={k} className="flex justify-between py-1.5"><span>{k}</span><span className="font-semibold">{v}</span></li>
          ))}
        </ul>
      )}
    </section>
  );

  return (
    <div className="space-y-6">
      <p className="text-slate-700">{s.intro}</p>
      <dl className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {tiles.map(([label, value]) => (
          <div key={label} className={card}>
            <dt className="text-sm text-slate-500">{label}</dt>
            <dd className="mt-1 text-3xl font-bold text-sea-900">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="grid gap-6 lg:grid-cols-2">
        {table(s.byLocality, data.by_locality)}
        {table(s.byTopic, data.by_topic)}
      </div>
    </div>
  );
}
