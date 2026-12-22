"use client";

import { useEffect, useState } from "react";
import type { Dictionary } from "@/lib/i18n";
import { operatorComplete, parseOperator, type Operator } from "@/lib/operator";
import { getSupabase } from "@/lib/supabase/client";

/** Name and contact details of whoever runs the site, or a plain note while they're missing. */
export function OperatorDetails({ t }: { t: Dictionary }) {
  const o = t.legal.operator;
  const [operator, setOperator] = useState<Operator | "failed" | null>(null);

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) return;
    void supabase.from("site_settings").select("value").eq("key", "legal.operator").maybeSingle()
      .then(({ data, error }) => setOperator(error ? "failed" : parseOperator(data?.value)));
  }, []);

  const rows = operator && operator !== "failed" ? ([
    [o.name, operator.name], [o.company, operator.company_number], [o.address, operator.address],
    [o.email, operator.email], [o.ico, operator.ico_number],
  ] as const).filter(([, value]) => value) : [];

  return (
    <section className="mt-6 rounded-md bg-sand-100 p-4" aria-labelledby="operator-heading" data-operator>
      <h2 id="operator-heading" className="text-xl font-bold text-sea-900">{o.title}</h2>
      {rows.length > 0 && (
        <dl className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-[auto_1fr]">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="font-semibold">{label}</dt>
              <dd className="mb-2 whitespace-pre-line break-words sm:mb-0">
                {label === o.email ? <a className="text-teal-700 underline" href={`mailto:${value}`}>{value}</a> : value}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {operator === "failed" && <p className="mt-2">{o.failed}</p>}
      {operator !== "failed" && (!operator || !operatorComplete(operator)) && <p className="mt-2 text-slate-700">{o.pending}</p>}
    </section>
  );
}
