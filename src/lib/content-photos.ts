import data from "./content-photos.json";
import type { Locale } from "@/lib/i18n";
import { withBase } from "@/lib/routes";

/**
 * Photographs of real places and communities, from Wikimedia Commons. Each one was checked by
 * eye against the place it's shown for, and its licence requires the author and licence to be
 * credited wherever it appears (see PhotoFrame and the photo credits page).
 *
 * Places are matched by their official reference (places.datamap_ref, fsa_ref or osm_ref), so a
 * photo stays with its place through re-imports. Never add a photo to `places` or `communities` that
 * isn't of that place. Anything with no photo of its own gets a labelled stand-in from `illustrations`
 * (see illustrations.ts). Files are public/images/content/<key>-<width>.webp.
 */
export interface ContentPhoto {
  key: string;
  title: string;
  author: string;
  license: string;
  licenseUrl: string;
  sourceUrl: string;
  /** Pixel widths available, smallest first. */
  widths: number[];
  /** Width divided by height. */
  ratio: number;
  /** CSS object-position, when the middle of the photo isn't the part to keep in a crop. */
  position?: string;
}

const photos = data.photos as Record<string, Omit<ContentPhoto, "key">>;
const places = data.places as Record<string, string>;
const communities = data.communities as Record<string, string>;
const explore = data.explore as Record<string, string>;
const history = data.history as Record<string, string>;

function find(key: string | undefined): ContentPhoto | null {
  const p = key ? photos[key] : undefined;
  return key && p ? { key, ...p } : null;
}

/** `refs` is missing until the database has the place_refs migration, so it's optional here. */
export function placePhoto(place: { refs?: string[]; origin?: string }): ContentPhoto | null {
  if (place.origin === "demo") return null;
  return find(place.refs?.map((r) => places[r]).find(Boolean));
}

export const communityPhoto = (slug: string | undefined): ContentPhoto | null => find(slug ? communities[slug] : undefined);

/** The photo for a place on Explore Anglesey, by its slug. */
export const explorePhoto = (slug: string): ContentPhoto | null => find(explore[slug]);

/** The picture for a moment on the story of Welsh timeline, by its key. */
export const historyPhoto = (key: string): ContentPhoto | null => find(history[key]);

export const contentPhotoSrc = (p: ContentPhoto, width: number) => withBase(`/images/content/${p.key}-${width}.webp`);
export const contentPhotoSrcSet = (p: ContentPhoto) => p.widths.map((w) => `${contentPhotoSrc(p, w)} ${w}w`).join(", ");

/** A photo chosen by name in code. Fails the build if it's removed, rather than showing a gap. */
export function contentPhoto(key: string): { photo: ContentPhoto; src: string; srcSet: string } {
  const photo = find(key);
  if (!photo) throw new Error(`No content photo called ${key}`);
  return { photo, src: contentPhotoSrc(photo, photo.widths[photo.widths.length - 1]), srcSet: contentPhotoSrcSet(photo) };
}

const illustrative = new Set(Object.values(data.illustrations).flat().filter((k) => k.startsWith("illustration-")));

/** For the credits page: photos of real places, or the stand-ins. */
export function allContentPhotos(locale: Locale, kind: "places" | "illustrations" = "places"): ContentPhoto[] {
  return Object.keys(photos).filter((k) => illustrative.has(k) === (kind === "illustrations")).map((k) => find(k)!).sort((a, b) => a.title.localeCompare(b.title, locale));
}
