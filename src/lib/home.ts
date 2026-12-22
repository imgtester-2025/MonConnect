import { contentPhoto, communityPhoto, type ContentPhoto } from "@/lib/content-photos";
import { photos, photoSrc, type PhotoKey } from "@/lib/photos";
import type { PlaceType } from "@/lib/places";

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
  contentSlide("beaumaris-castle", { en: "Beaumaris Castle", cy: "Castell Biwmares" }, "center 45%", "Beaumaris Castle"),
  contentSlide("porth-dafarch", { en: "Porth Dafarch, Holy Island", cy: "Porth Dafarch, Ynys Gybi" }, "center 45%", "Porth Dafarch"),
];

/** Ideas for a day out: each opens Places to Visit already filtered. */
export const dayOutIdeas = [
  { type: "beach", photo: "traeth-lligwy" },
  { type: "castle", photo: "beaumaris-castle" },
  { type: "historic_site", photo: "bryn-celli-ddu-burial-chamber" },
  { type: "nature_reserve", photo: "nant-y-pandy-the-dingle" },
] as const satisfies readonly { type: PlaceType; photo: string }[];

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
