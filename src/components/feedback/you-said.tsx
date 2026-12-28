"use client";

import { useEffect, useState } from "react";
import type { Dictionary, Locale } from "@/lib/i18n";
import { getSupabase } from "@/lib/supabase/client";

export interface Outcome {
  id: string;
  said_en: string;
  did_en: string;
  said_cy: string | null;
  did_cy: string | null;
  done_on: string;
  published: boolean;
}

/** The public "You said, we did" list. Administrators write it, in Admin → Feedback. */
export function YouSaid({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const f = t.feedback;
  const [rows, setRows] = useState<Outcome[] | "failed" | null>(null);
  useEffect(() => {
    if (!supabase) return;
    supabase.from("feedback_outcomes").select("id, said_en, did_en, said_cy, did_cy, done_on, published").eq("published", true)
      .order("done_on", { ascending: false }).limit(50)
      .then(({ data, error }) => setRows(error ? "failed" : (data as Outcome[])));
  }, [supabase]);

  const date = new Intl.DateTimeFormat(locale === "cy" ? ["cy-GB", "en-GB"] : "en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  return (
    <section className="mt-10 border-t border-slate-200 pt-6" aria-labelledby="you-said">
      <h2 id="you-said" className="text-xl font-bold text-sea-900">{f.saidTitle}</h2>
      <p className="mt-1 text-slate-700">{f.saidIntro}</p>
      {(rows === "failed" || !supabase) && <p className="mt-3 text-slate-600">{f.saidFailed}</p>}
      {Array.isArray(rows) && rows.length === 0 && <p className="mt-3 text-slate-600">{f.saidNone}</p>}
      {Array.isArray(rows) && (
        <ul className="mt-4 space-y-4" data-you-said>
          {rows.map((r) => {
            const welsh = locale === "cy" && r.said_cy && r.did_cy;
            const lang = welsh ? "cy" : "en";
            return (
              <li key={r.id} className="rounded-lg border border-slate-200 bg-white p-4">
                <p className="text-sm font-semibold text-slate-600">{f.said}</p>
                <p className="break-words" lang={lang}>{welsh ? r.said_cy : r.said_en}</p>
                <p className="mt-3 text-sm font-semibold text-teal-700">{f.did}</p>
                <p className="break-words font-medium text-sea-900" lang={lang}>{welsh ? r.did_cy : r.did_en}</p>
                <p className="mt-2 text-sm text-slate-600">{date.format(new Date(r.done_on))}</p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
