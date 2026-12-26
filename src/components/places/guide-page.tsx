"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Notice } from "@/components/auth/field";
import { PlaceListCard } from "@/components/places/places";
import { PlaceMap } from "@/components/places/place-map";
import { useGuide } from "@/lib/guide";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import type { PlaceCard } from "@/lib/places";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

/** Everything a visitor has saved, as cards and on a map. */
export function GuidePage({ locale, t }: { locale: Locale; t: Dictionary }) {
  const supabase = getSupabase();
  const g = t.explore.guide;
  const { ids, remove } = useGuide();
  const [mounted, setMounted] = useState(false);
  const [found, setFound] = useState<Record<string, PlaceCard>>({});
  const [failed, setFailed] = useState(false);
  const [gone, setGone] = useState(false);

  useEffect(() => setMounted(true), []);
  const missing = ids.filter((id) => !found[id]).join(",");
  useEffect(() => {
    if (!supabase || !missing) return;
    let cancelled = false;
    void Promise.all(missing.split(",").map(async (id) => ({ id, ...(await supabase.rpc("place_page", { p_id: id })) }))).then((answers) => {
      if (cancelled) return;
      // A place that failed to load is kept: only a clear "not listed" answer takes it out.
      setFailed(answers.some((a) => a.error));
      const absent = answers.filter((a) => !a.error && !a.data).map((a) => a.id);
      if (absent.length) {
        setGone(true);
        remove(absent);
      }
      setFound((old) => ({ ...old, ...Object.fromEntries(answers.filter((a) => a.data).map((a) => [a.id, a.data as PlaceCard])) }));
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, missing]);

  const places = useMemo(() => ids.map((id) => found[id]).filter(Boolean), [ids, found]);

  if (!supabase) return <Notice tone="info">{t.places.unavailable}</Notice>;
  if (!mounted) return <p className="text-slate-600">{t.places.loading}</p>;
  const button = "rounded-full bg-sea-900 px-5 py-2.5 font-bold text-white hover:bg-teal-700";
  return (
    <div className="space-y-6">
      {gone && <Notice tone="info">{g.gone}</Notice>}
      {failed && <Notice tone="error">{t.auth.genericError}</Notice>}
      {ids.length === 0 ? (
        <div className="rounded-2xl bg-white p-8 text-center shadow-sm">
          <p className="font-display text-2xl font-semibold text-sea-900">{g.empty}</p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <Link href={href(locale, "places")} className={button}>{g.emptyVisit}</Link>
            <Link href={href(locale, "eat-drink")} className={button}>{g.emptyEat}</Link>
          </div>
        </div>
      ) : (
        <>
          <p className="font-semibold text-sea-900" aria-live="polite">{ids.length === 1 ? g.countOne : format(g.count, { count: ids.length })}</p>
          {places.length < ids.length && !failed && <p className="text-slate-600">{t.places.loading}</p>}
          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {places.map((p) => <PlaceListCard key={p.id} p={p} t={t} locale={locale} />)}
          </ul>
          {places.length > 0 && <PlaceMap places={places} locale={locale} t={t} />}
        </>
      )}
      <p className="text-sm text-slate-600">{g.device}</p>
    </div>
  );
}
