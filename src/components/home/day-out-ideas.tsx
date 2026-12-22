"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PhotoImage } from "@/components/content-photo";
import { Credits, Heading, zoom } from "@/components/home/parts";
import { contentPhoto } from "@/lib/content-photos";
import { ideasFor } from "@/lib/home";
import type { Dictionary, Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { seasonOf, type Season } from "@/lib/sun";

/** Postcards for the time of year. Each opens a list already filtered to that kind of place. */
export function DayOutIdeas({ locale, t, built }: { locale: Locale; t: Dictionary; built: Season }) {
  // The page is built ahead of time; the visitor's own date decides the season.
  const [season, setSeason] = useState(built);
  useEffect(() => setSeason(seasonOf(new Date())), []);
  const cards = ideasFor(season).map((c) => ({ ...c, photo: contentPhoto(c.photo).photo }));
  return (
    <section aria-labelledby="ideas-heading" data-season={season}>
      <Heading id="ideas-heading" title={t.home.ideasTitle} body={t.explore.seasons[season]} link={{ href: `${href(locale, "places")}?view=map`, label: t.explore.handy.links.map }} />
      <ul className="-mx-4 mt-6 flex snap-x scroll-px-4 gap-4 overflow-x-auto px-4 pb-3 lg:mx-0 lg:grid lg:grid-cols-4 lg:overflow-visible lg:px-0">
        {cards.map((c) => (
          <li key={c.type} className="w-60 shrink-0 snap-start lg:w-auto">
            <Link href={`${href(locale, c.page)}?type=${c.type}`} className="group block rounded-lg bg-white p-3 shadow-md transition hover:-translate-y-1 hover:shadow-xl">
              <span className="block aspect-[4/5] overflow-hidden rounded-md bg-sea-100">
                <PhotoImage photo={c.photo} alt="" sizes="(min-width: 1024px) 17rem, 15rem" className={`object-cover ${zoom}`} />
              </span>
              <span className="block px-1 pb-1 pt-3 font-display text-xl font-semibold leading-tight text-sea-900">{t.places.types[c.type]}</span>
            </Link>
          </li>
        ))}
      </ul>
      <Credits t={t} list={cards.map((c) => c.photo)} />
    </section>
  );
}
