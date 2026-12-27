"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatDay, localName } from "@/components/marketplace/shared";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { groupResources, resourceColumns, type ResourceCost, type ResourceKind, type WelshResource } from "@/lib/learn-welsh";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

const costStyle: Record<ResourceCost, string> = { free: "bg-mint-100 text-teal-700", part: "bg-sea-100 text-sea-900", paid: "bg-sand-100 text-sea-900" };
type Row = WelshResource & { checked_at: string };

/** Links kept by administrators, grouped by kind. Dated ones disappear after their last day. */
export function WelshResources({ kinds, locale, t }: { kinds: readonly ResourceKind[]; locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const r = t.welsh.resources;
  const [rows, setRows] = useState<Row[] | null | "failed">(supabase ? null : "failed");
  useEffect(() => {
    if (!supabase) return;
    let active = true;
    void supabase.from("welsh_resources").select(`${resourceColumns}, checked_at`).eq("active", true).in("kind", [...kinds]).or(`show_until.is.null,show_until.gte.${new Date().toISOString().slice(0, 10)}`).order("sort_order")
      .then(({ data, error }) => active && setRows(error ? "failed" : (data as Row[])));
    return () => {
      active = false;
    };
  }, [supabase, kinds]);

  if (rows === null) return <p className="text-slate-600">{r.loading}</p>;
  if (rows === "failed") return <p role="alert" className="rounded-xl bg-white p-5 shadow-sm">{r.unavailable}</p>;
  const oldest = rows.map((x) => x.checked_at).sort()[0];
  return (
    <div className="space-y-8" data-welsh-resources>
      {groupResources(rows, kinds).map((group) => (
        <section key={group.kind} aria-labelledby={`kind-${group.kind}`}>
          <h3 id={`kind-${group.kind}`} className="text-2xl text-sea-900">{r.kinds[group.kind]}</h3>
          <ul className="mt-3 grid gap-4 sm:grid-cols-2">
            {group.rows.map((x) => (
              <li key={x.id} className="rounded-xl bg-white p-5 shadow-sm">
                <a className="text-lg font-bold text-teal-700 underline" href={(locale === "cy" && x.url_cy) || x.url} target="_blank" rel="noopener noreferrer">{localName(x, locale)}</a>
                <p className="mt-1 text-slate-800">{x[`about_${locale}`]}</p>
                <p className={`mt-3 inline-block rounded-full px-3 py-1 text-sm font-semibold ${costStyle[x.cost]}`}>{r.costs[x.cost]}</p>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <p className="text-sm text-slate-700">
        {oldest && <>{format(r.checked, { date: formatDay(oldest, locale) })} </>}
        {r.suggest} <Link className="text-teal-700 underline" href={href(locale, "help")}>{r.tell}</Link>
      </p>
    </div>
  );
}
