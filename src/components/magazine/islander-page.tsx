"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { Notice } from "@/components/auth/field";
import { IslandMark } from "@/components/magazine/island-mark";
import { useSiteState } from "@/components/site-state";
import { formatPence } from "@/lib/business/model";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { coverUrl, monthName, wordsFor, type MagazinePage, type MagazineWord } from "@/lib/magazine";
import { getSupabase } from "@/lib/supabase/client";

const panel = "rounded-3xl bg-white p-6 shadow-sm sm:p-8";
const external = { target: "_blank", rel: "noopener noreferrer" } as const;

const Magazine = createContext<{ page: MagazinePage | null; failed: boolean }>({ page: null, failed: false });

/** Loads the page's details once, for both the photograph at the top and everything below it. */
export function MagazineDetails({ children }: { children: React.ReactNode }) {
  const site = useSiteState();
  const [page, setPage] = useState<MagazinePage | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const supabase = getSupabase();
    if (!site.islander || !supabase) return;
    void supabase.rpc("magazine_page").then(({ data, error }) => {
      setFailed(Boolean(error));
      setPage(data as MagazinePage | null);
    });
  }, [site.islander]);
  return <Magazine.Provider value={{ page, failed }}>{children}</Magazine.Provider>;
}

/** One of the lines over the photograph, as the administrator worded it. */
export function MagazineLine({ locale, t, word }: { locale: Locale; t: Dictionary; word: MagazineWord }) {
  return <>{wordsFor(t, locale, useContext(Magazine).page?.wording)[word]}</>;
}

/** The Islander's page: its covers, its own links and where to buy it. Administrators fill it in. */
export function IslanderPage({ locale, t }: { locale: Locale; t: Dictionary }) {
  const m = t.magazine;
  const site = useSiteState();
  const { page, failed } = useContext(Magazine);

  if (site.status === "loading") return <p className="text-slate-600">{m.loading}</p>;
  if (!site.islander) return <Notice tone="info">{m.off}</Notice>;
  if (failed) return <Notice tone="info">{m.failed}</Notice>;
  if (!page) return <p className="text-slate-600">{m.loading}</p>;

  const supabase = getSupabase()!;
  const words = wordsFor(t, locale, page.wording);
  const about = locale === "cy" ? page.about_cy ?? page.about_en : page.about_en ?? page.about_cy;
  return (
    <div className="space-y-8" data-islander-page>
      <div className="grid items-center gap-8 lg:grid-cols-2">
        {page.photo_path ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={coverUrl(supabase, page.photo_path)} alt={m.photoAlt} className="h-auto w-full rounded-3xl shadow-sm" />
        ) : (
          <div className="flex aspect-[4/3] items-center justify-center rounded-3xl bg-sand-100"><IslandMark className="h-40 w-40" /></div>
        )}
        <section aria-labelledby="about-heading" className={panel}>
          <h2 id="about-heading" className="text-3xl text-sea-900">{words.aboutTitle}</h2>
          {about && <p className="mt-3 whitespace-pre-line break-words text-lg text-slate-800">{about}</p>}
          {page.price_pence !== null && <p className="mt-4 font-display text-2xl font-semibold text-sea-900">{format(m.price, { price: formatPence(page.price_pence, locale) })}</p>}
          <div className="mt-5 flex flex-wrap gap-3">
            {page.instagram_url && <a href={page.instagram_url} {...external} className="max-w-full break-words rounded-full bg-sea-900 px-6 py-3 font-bold text-white shadow hover:bg-teal-700">{words.instagram}</a>}
            {page.buy_url && <a href={page.buy_url} {...external} className="max-w-full break-words rounded-full bg-sun-400 px-6 py-3 font-bold text-sea-900 shadow hover:bg-sun-300">{words.buyOnline}</a>}
            {page.email && <a href={`mailto:${page.email}`} className="max-w-full break-words rounded-full border-2 border-sea-900 px-6 py-2.5 font-bold text-sea-900 hover:bg-sea-100">{words.email}</a>}
          </div>
          {page.email && <p className="mt-3 break-words text-slate-700">{page.email}</p>}
          <p className="mt-5 text-sm text-slate-600">{words.independent}</p>
        </section>
      </div>

      {page.editions.length > 0 && (
        <section aria-labelledby="editions-heading">
          <h2 id="editions-heading" className="text-3xl text-sea-900">{words.editionsTitle}</h2>
          <ul className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {page.editions.map((e) => (
              <li key={e.volume} className="flex flex-col overflow-hidden rounded-3xl bg-white shadow-sm" data-edition={e.volume}>
                {e.cover_path ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={coverUrl(supabase, e.cover_path)} alt={format(m.coverAlt, { volume: e.volume, year: e.year })} loading="lazy" className="aspect-[4/3] w-full bg-sand-100 object-contain p-4" />
                ) : (
                  <div className={`flex aspect-[4/3] flex-col items-center justify-center gap-3 p-6 ${e.status === "coming" ? "bg-sea-100" : "bg-sand-100"}`}>
                    <IslandMark className="h-24 w-24" />
                    {e.status === "coming" && <p className="text-center font-display text-xl font-semibold text-sea-900">{words.coverSoon}</p>}
                  </div>
                )}
                <div className="p-6">
                  <h3 className="text-2xl text-sea-900">{format(m.volume, { volume: e.volume })}</h3>
                  <p className="text-lg text-slate-700">{e.year}</p>
                  <p className={`mt-3 inline-block rounded-full px-3 py-1 font-semibold ${{ coming: "bg-sun-300 text-sea-900", in_shops: "bg-teal-100 text-teal-800", sold_out: "bg-alert-100 text-alert-700", past: "bg-slate-100 text-slate-700" }[e.status]}`}>
                    {e.status === "in_shops" ? words.inShops : e.status === "sold_out" ? words.soldOut : e.status === "past" ? words.past : e.due_month ? format(m.due, { month: monthName(e.due_month, locale) }) : words.soon}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="buy-heading" className={panel}>
        <h2 id="buy-heading" className="text-3xl text-sea-900">{words.buyTitle}</h2>
        {page.stockists.length === 0 ? <p className="mt-3 text-lg text-slate-700">{words.stockistsSoon}</p> : (
          <ul className="mt-3 grid gap-x-8 sm:grid-cols-2">
            {page.stockists.map((s, i) => (
              <li key={i} className="min-w-0 break-words border-b border-slate-100 py-3">
                {s.url ? <a href={s.url} {...external} className="font-semibold text-teal-700 underline">{s.name}</a> : <span className="font-semibold text-sea-900">{s.name}</span>}
                <span className="block text-slate-700">{s.place}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
