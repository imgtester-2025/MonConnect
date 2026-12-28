"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { inputClass } from "@/components/auth/field";
import { localName } from "@/components/marketplace/shared";
import { eventCategories, type CommunityBrief } from "@/lib/events";
import { finderPath, type FinderKind } from "@/lib/home";
import type { Dictionary, Locale } from "@/lib/i18n";
import { eatTypes, sportTypes, visitTypes } from "@/lib/places";
import { href } from "@/lib/routes";
import { byLabel, byName } from "@/lib/sort";
import { getSupabase } from "@/lib/supabase/client";

const kinds: FinderKind[] = ["visit", "eat", "sport", "on"];

/** One question under the opening photo; the answer is a list page, already filtered. */
export function Finder({ locale, t }: { locale: Locale; t: Dictionary }) {
  const router = useRouter();
  const supabase = getSupabase();
  const f = t.explore.finder;
  const [kind, setKind] = useState<FinderKind>("visit");
  const [what, setWhat] = useState("");
  const [where, setWhere] = useState("");
  const [free, setFree] = useState(false);
  const [communities, setCommunities] = useState<CommunityBrief[]>([]);
  useEffect(() => {
    if (!supabase) return;
    void supabase.rpc("community_list").then(({ data }) => setCommunities((data ?? []) as CommunityBrief[]));
  }, [supabase]);

  const options: [string, string][] = kind === "on"
    ? eventCategories.map((k) => [k, t.news.categories[k]])
    : { visit: visitTypes, eat: eatTypes, sport: sportTypes }[kind].map((k) => [k, t.places.types[k]]);
  const sorted = byName(communities, locale);

  return (
    <form aria-labelledby="finder-heading" className="rounded-2xl bg-white p-4 shadow-xl sm:p-6" data-finder
      onSubmit={(e) => {
        e.preventDefault();
        router.push(finderPath(href(locale), { kind, what, where, free }));
      }}>
      <h2 id="finder-heading" className="text-2xl text-sea-900">{f.title}</h2>
      <div role="group" aria-labelledby="finder-heading" className="mt-3 flex flex-wrap gap-2">
        {kinds.map((k) => (
          <button key={k} type="button" aria-pressed={kind === k} onClick={() => { setKind(k); setWhat(""); setFree(false); }}
            className={`rounded-full px-4 py-2 font-semibold ${kind === k ? "bg-sea-900 text-white" : "bg-sea-100 text-sea-900 hover:bg-mint-300"}`}>
            {f.kinds[k]}
          </button>
        ))}
      </div>
      <div className="mt-4 grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
        <label className="block text-sm font-semibold" htmlFor="finder-what">
          {f.what}
          <select id="finder-what" className={inputClass} value={what} onChange={(e) => setWhat(e.target.value)}>
            <option value="">{t.places.anything}</option>
            {byLabel(options, ([, label]) => label, locale).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold" htmlFor="finder-where">
          {f.where}
          <select id="finder-where" className={inputClass} value={where} onChange={(e) => setWhere(e.target.value)}>
            <option value="">{t.places.allCommunities}</option>
            {sorted.map((c) => <option key={c.slug} value={c.slug}>{localName(c, locale)}</option>)}
          </select>
        </label>
        <button type="submit" className="rounded-full bg-sun-400 px-8 py-2.5 text-lg font-bold text-sea-900 hover:bg-sun-300">{f.go}</button>
      </div>
      {(kind === "visit" || kind === "on") && (
        <label className="mt-3 inline-flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" className="h-4 w-4" checked={free} onChange={(e) => setFree(e.target.checked)} />
          {kind === "visit" ? f.freeEntry : f.freeEvents}
        </label>
      )}
    </form>
  );
}
