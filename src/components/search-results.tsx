"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { getSupabase } from "@/lib/supabase/client";

interface PlaceMatch {
  slug: string;
  name_en: string;
  name_cy: string;
  kind: string;
  on_anglesey: boolean;
}

type State =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "done"; places: PlaceMatch[] }
  | { kind: "error" }
  | { kind: "unavailable" };

export function SearchResults({ locale, t }: { locale: Locale; t: Dictionary }) {
  const query = (useSearchParams()?.get("q") ?? "").trim().slice(0, 100);
  const [state, setState] = useState<State>({ kind: "idle" });

  useEffect(() => {
    if (query.length < 2) {
      setState({ kind: "idle" });
      return;
    }
    const supabase = getSupabase();
    if (!supabase) {
      setState({ kind: "unavailable" });
      return;
    }
    let cancelled = false;
    setState({ kind: "loading" });
    supabase
      .rpc("search_locations", { q: query, max_results: 10 })
      .then(({ data, error }) => {
        if (cancelled) return;
        setState(error ? { kind: "error" } : { kind: "done", places: (data ?? []) as PlaceMatch[] });
      });
    return () => {
      cancelled = true;
    };
  }, [query]);

  if (!query) return <p className="mt-4 text-slate-700">{t.search.noQuery}</p>;

  return (
    <div className="mt-6 space-y-6" aria-live="polite">
      <h2 className="text-xl font-semibold text-sea-900">{format(t.search.resultsFor, { query })}</h2>
      {state.kind === "loading" && <p className="text-slate-600">…</p>}
      {state.kind === "error" && <p className="text-alert-700">{t.auth.genericError}</p>}
      {state.kind === "unavailable" && <p className="text-slate-700">{t.status.notConnected}</p>}
      {state.kind === "done" && state.places.length > 0 && (
        <section>
          <h3 className="font-semibold text-slate-800">{t.search.matchingLocalities}</h3>
          <ul className="mt-2 divide-y divide-sea-100 rounded-lg bg-white shadow-sm">
            {state.places.map((p) => (
              <li key={p.slug} className="px-4 py-3">
                <span className="font-medium">{locale === "cy" ? p.name_cy : p.name_en}</span>
                {p.name_cy !== p.name_en && (
                  <span className="ml-2 text-slate-600" lang={locale === "cy" ? "en" : "cy"}>
                    ({locale === "cy" ? p.name_en : p.name_cy})
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="rounded-lg border border-dashed border-sea-700/40 bg-white p-4 text-slate-700">{t.search.unavailable}</p>
    </div>
  );
}
