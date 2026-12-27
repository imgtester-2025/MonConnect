import Link from "next/link";
import { CardPhoto, PhotoCreditLine } from "@/components/content-photo";
import { formatDay } from "@/components/marketplace/shared";
import { SaveButton } from "@/components/places/save-button";
import { communityPhoto, explorePhoto, type ContentPhoto } from "@/lib/content-photos";
import type { Cost, ExploreSpot } from "@/lib/explore";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { illustration } from "@/lib/illustrations";
import { href } from "@/lib/routes";

export const spotName = (s: ExploreSpot, locale: Locale) => (locale === "cy" ? s.name_cy : s.name_en);

/** The town or village shown, and named, for places with no photo of their own yet. */
const nearby: Record<string, { community: string } & Record<Locale, string>> = {
  "beaumaris-gaol": { community: "beaumaris", en: "Beaumaris", cy: "Biwmares" },
  "aberlleiniog-castle": { community: "llangoed", en: "Llangoed", cy: "Llangoed" },
  "oriel-mon": { community: "llangefni", en: "Llangefni", cy: "Llangefni" },
  "llyn-cefni": { community: "llangefni", en: "Llangefni", cy: "Llangefni" },
};

/** The place itself if we have it; otherwise its town, or a stand-in, labelled as such. */
export function spotPhoto(slug: string, t: Dictionary, locale: Locale): { photo: ContentPhoto; label?: string } {
  const own = explorePhoto(slug);
  if (own) return { photo: own };
  const near = nearby[slug];
  const town = communityPhoto(near?.community);
  return town ? { photo: town, label: format(t.photos.areaPhoto, { place: near[locale] }) } : { photo: illustration("general", slug), label: t.photos.illustrative };
}

export function costText(cost: Cost | null, t: Dictionary, locale: Locale): string {
  const s = t.spots;
  if (!cost) return s.unknown;
  return cost[locale] ?? { open: s.open, free: s.free, paid: s.paid, none: s.noParking }[cost.kind];
}

const link = "text-teal-700 underline";
const away = { target: "_blank", rel: "noopener noreferrer" };

function CostLine({ label, cost, name, t, locale }: { label: string; cost: Cost | null; name: string; t: Dictionary; locale: Locale }) {
  return (
    <>
      <dt className="font-semibold text-sea-900">{label}</dt>
      <dd className="min-w-0 text-slate-800">
        {costText(cost, t, locale)}
        {cost?.url && (
          <a href={cost.url} {...away} aria-label={`${label}, ${name}: ${format(t.spots.checked, { date: formatDay(cost.checked, locale) })}`} className={`block text-xs ${link}`}>
            {format(t.spots.checked, { date: formatDay(cost.checked, locale) })}
          </a>
        )}
      </dd>
    </>
  );
}

/** One place: why go, what it costs, and the way there. `number` matches its marker on the area map. */
export function SpotCard({ s, number, t, locale, onGo }: { s: ExploreSpot; number: number | null; t: Dictionary; locale: Locale; onGo: (slug: string) => void }) {
  const d = t.spots;
  const name = spotName(s, locale);
  const { photo, label } = spotPhoto(s.slug, t, locale);
  const note = locale === "cy" ? s.note_cy : s.note_en;
  return (
    <li id={`spot-${s.slug}`} tabIndex={-1} className="relative flex scroll-mt-24 flex-col overflow-hidden rounded-2xl bg-white shadow-sm" data-spot={s.slug}>
      <CardPhoto photo={photo} label={label} />
      {number !== null && <span aria-hidden="true" className="absolute left-3 top-3 flex h-10 w-10 items-center justify-center rounded-full border-2 border-white bg-sea-900 text-lg font-bold text-white shadow">{number}</span>}
      {s.place_id && <SaveButton id={s.place_id} name={name} t={t} className="absolute right-3 top-3" />}
      <div className="flex grow flex-col px-4 pb-3 pt-3">
        <p className="flex flex-wrap gap-1.5 text-xs font-semibold">
          <span className="rounded bg-sea-100 px-1.5 py-0.5 text-sea-900">{d.areas[s.area]}</span>
          <span className="rounded bg-sea-100 px-1.5 py-0.5 text-sea-900">{t.places.type[s.type]}</span>
          {s.kind === "gem" && <span className="rounded bg-sun-400 px-1.5 py-0.5 text-sea-950">{d.gem}</span>}
        </p>
        <h3 className="mt-1 text-xl font-semibold text-sea-900">{name}</h3>
        <p className="mt-1 text-slate-700">{locale === "cy" ? s.why_cy : s.why_en}</p>
        <dl className="mb-4 mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          <CostLine label={d.entry} cost={s.entry} name={name} t={t} locale={locale} />
          <CostLine label={d.parking} cost={s.parking} name={name} t={t} locale={locale} />
          {s.toilets && <><dt className="font-semibold text-sea-900">{d.toilets}</dt><dd className="text-slate-800">{d.toiletsAre[s.toilets]}</dd></>}
          {s.dogs && <><dt className="font-semibold text-sea-900">{d.dogs}</dt><dd className="text-slate-800">{d.dogsAre[s.dogs]}</dd></>}
          {note && <><dt className="font-semibold text-sea-900">{d.note}</dt><dd className="text-slate-800">{note}</dd></>}
        </dl>
        <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2">
          <button type="button" onClick={() => onGo(s.slug)} aria-label={format(d.directionsTo, { name })} data-go={s.slug}
            className="min-h-11 rounded-full bg-teal-700 px-5 py-2 font-bold text-white hover:bg-sea-900">{d.directions}</button>
          {s.place_id && <Link href={`${href(locale, "place")}?id=${s.place_id}`} aria-label={`${d.more}: ${name}`} className={`font-semibold ${link}`}>{d.more}</Link>}
        </div>
      </div>
      <p className="px-4 pb-3 text-[11px] text-slate-500">
        <a className="underline" href={s.source_url} {...away}>{format(d.about, { source: s.source_name })}</a>
        <PhotoCreditLine photo={photo} t={t} className="block" />
      </p>
    </li>
  );
}
