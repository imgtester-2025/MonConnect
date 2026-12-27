import Link from "next/link";
import { AreaNames, AreaShapes } from "@/components/explore/area-map";
import { Heading } from "@/components/home/parts";
import { exploreAreas, mapFrame, mapShape } from "@/lib/explore";
import type { Dictionary, Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";

/** The way in to Explore Anglesey from the home page. */
export function ExploreBand({ locale, t }: { locale: Locale; t: Dictionary }) {
  const d = t.spots;
  const page = href(locale, "explore-anglesey");
  return (
    <section aria-labelledby="explore-heading" className="grid items-center gap-6 rounded-3xl bg-white p-4 shadow-sm sm:p-8 lg:grid-cols-2" data-explore-band>
      <div className="min-w-0">
        <Heading id="explore-heading" title={d.title} body={d.home.body} />
        <ul className="mt-5 flex flex-wrap gap-2">
          {exploreAreas.map((a) => (
            <li key={a}>
              <Link href={`${page}?area=${a}`} className="inline-flex min-h-11 items-center rounded-full px-4 py-2 font-semibold text-sea-900 ring-1 ring-slate-300 hover:bg-sea-100">{d.areas[a]}</Link>
            </li>
          ))}
        </ul>
        <Link href={page} className="mt-5 inline-block rounded-full bg-teal-700 px-6 py-3 text-lg font-bold text-white hover:bg-sea-900">{d.home.go}</Link>
      </div>
      {/* The button above goes to the same page, so this one is left out for keyboards and screen readers. */}
      <Link href={page} aria-hidden="true" tabIndex={-1} className={`block ${mapFrame}`} style={mapShape}>
        <AreaShapes />
        <AreaNames t={t} />
      </Link>
    </section>
  );
}
