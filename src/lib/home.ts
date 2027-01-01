import { contentPhoto, communityPhoto, type ContentPhoto } from "@/lib/content-photos";
import { photos, photoSrc, type PhotoKey } from "@/lib/photos";
import type { PlaceType } from "@/lib/places";
import type { Season } from "@/lib/sun";

/** What the homepage shows and in what order. Every photograph is of the place it names. */
type Bilingual = { en: string; cy: string };

export interface Slide {
  key: string;
  place: Bilingual;
  src: string;
  srcSet: string;
  position: string;
  credit: Pick<ContentPhoto, "author" | "license" | "licenseUrl" | "sourceUrl">;
  /** Finds this place in Places to Visit, when it's listed there. */
  query?: string;
}

function contentSlide(key: string, place: Bilingual, position: string, query: string): Slide {
  const { photo, src, srcSet } = contentPhoto(key);
  return { key, place, src, srcSet, position, credit: photo, query };
}

function pageSlide(key: PhotoKey, position: string): Slide {
  const p = photos[key];
  return { key, place: p.place, src: photoSrc(key, 1920), srcSet: `${photoSrc(key, 960)} 960w, ${photoSrc(key, 1920)} 1920w`, position, credit: p };
}

export const heroSlides: Slide[] = [
  pageSlide("south-stack-thrift", "center 35%"),
  contentSlide("newborough-warren-and-ynys-llanddwyn", { en: "Tŵr Mawr lighthouse, Llanddwyn", cy: "Goleudy Tŵr Mawr, Llanddwyn" }, "center 45%", "Llanddwyn"),
  contentSlide("beaumaris-castle", { en: "Beaumaris Castle", cy: "Castell Biwmares" }, "78% 45%", "Beaumaris Castle"),
  contentSlide("porth-dafarch", { en: "Porth Dafarch, Holy Island", cy: "Porth Dafarch, Ynys Gybi" }, "center 45%", "Porth Dafarch"),
];

/** The buttons on the opening photograph. */
export const quickLinks = [
  { key: "travel", slug: "travel" },
  { key: "whatsOn", slug: "whats-on" },
  { key: "freebay", slug: "freebay" },
  { key: "business", slug: "businesses" },
] as const;

/** Takes Freebay's button while Freebay is closed: the first of these that is open. */
export const quickStandIns = [
  { key: "forSale", slug: "for-sale" },
  { key: "jobs", slug: "jobs" },
] as const;

/** Ideas for a day out: each opens a list already filtered to that kind of place. */
const ideas = {
  beach: { type: "beach", page: "places", photo: "traeth-lligwy" },
  castle: { type: "castle", page: "places", photo: "beaumaris-castle" },
  ancient: { type: "historic_site", page: "places", photo: "bryn-celli-ddu-burial-chamber" },
  nature: { type: "nature_reserve", page: "places", photo: "nant-y-pandy-the-dingle" },
  pub: { type: "pub", page: "eat-drink", photo: "the-ship-inn" },
} as const satisfies Record<string, { type: PlaceType; page: string; photo: string }>;

const bySeason = {
  winter: [ideas.pub, ideas.castle, ideas.nature, ideas.ancient],
  spring: [ideas.nature, ideas.ancient, ideas.beach, ideas.castle],
  summer: [ideas.beach, ideas.nature, ideas.castle, ideas.ancient],
  autumn: [ideas.nature, ideas.castle, ideas.ancient, ideas.pub],
} as const satisfies Record<Season, readonly unknown[]>;
export const ideasFor = (season: Season) => bySeason[season];

export type FinderKind = "visit" | "eat" | "sport" | "on";
/** Where the finder sends someone: a list page with its filters already set. */
export function finderPath(home: string, q: { kind: FinderKind; what: string; where: string; free: boolean }): string {
  const p = new URLSearchParams();
  if (q.what) p.set(q.kind === "on" ? "category" : "type", q.what);
  if (q.where) p.set("community", q.where);
  if (q.free && q.kind === "visit") p.set("filter", "free_entry");
  if (q.free && q.kind === "on") p.set("free", "1");
  const page = { visit: "places", eat: "eat-drink", sport: "sport-leisure", on: "whats-on" }[q.kind];
  return `${home}${page}/${p.size ? `?${p}` : ""}`;
}

/** Place-name stories, each checked against the page it links to. */
export const nameStories = [
  { key: "holyhead", path: "community/?slug=holyhead", source: { name: "Wikipedia", url: "https://en.wikipedia.org/wiki/Holyhead" } },
  { key: "beaumaris", path: "community/?slug=beaumaris", source: { name: "Wikipedia", url: "https://en.wikipedia.org/wiki/Beaumaris" } },
  { key: "llanddwyn", path: "places/?q=Llanddwyn", source: { name: "Wikipedia", url: "https://en.wikipedia.org/wiki/Ynys_Llanddwyn" } },
  { key: "mon", path: "", source: { name: "Wikipedia", url: "https://en.wikipedia.org/wiki/Anglesey" } },
] as const;

/** National numbers that don't change by area. */
export const islandNumbers = [
  { key: "emergency", number: "999" },
  { key: "nhs", number: "111" },
  { key: "police", number: "101" },
  { key: "power", number: "105" },
  { key: "flood", number: "0345 988 1188" },
] as const;

/** A first few communities to jump to; the full list is one tap away. */
export const homeCommunities: { slug: string; name: Bilingual; photo: ContentPhoto | null }[] = [
  { slug: "holyhead", name: { en: "Holyhead", cy: "Caergybi" } },
  { slug: "llangefni", name: { en: "Llangefni", cy: "Llangefni" } },
  { slug: "amlwch", name: { en: "Amlwch", cy: "Amlwch" } },
  { slug: "menai-bridge", name: { en: "Menai Bridge", cy: "Porthaethwy" } },
  { slug: "beaumaris", name: { en: "Beaumaris", cy: "Biwmares" } },
  { slug: "moelfre", name: { en: "Moelfre", cy: "Moelfre" } },
  { slug: "llanfaelog", name: { en: "Llanfaelog", cy: "Llanfaelog" } },
  { slug: "rhosyr", name: { en: "Rhosyr", cy: "Rhosyr" } },
].map((c) => ({ ...c, photo: communityPhoto(c.slug) }));
