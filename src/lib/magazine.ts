import type { SupabaseClient } from "@supabase/supabase-js";
import { format, type Dictionary, type Locale } from "@/lib/i18n";

export const editionStatuses = ["coming", "in_shops", "sold_out", "past"] as const;
export type EditionStatus = (typeof editionStatuses)[number];

/** The Islander's page, from public.magazine_page(). Null while it is switched off. */
export interface MagazinePage {
  instagram_url: string | null;
  buy_url: string | null;
  price_pence: number | null;
  about_en: string | null;
  about_cy: string | null;
  email: string | null;
  wording: unknown;
  /** Null shows the photo that comes with the site. */
  photo_path: string | null;
  editions: { volume: number; year: number; status: EditionStatus; due_month: string | null; cover_path: string | null }[];
  stockists: { name: string; place: string; url: string | null }[];
}

export const ISLANDER_FLAG = "module.islander";
export const ISLANDER_SLUG = "the-islander";
export const MAGAZINE_COVERS_BUCKET = "magazine-covers";

/** The main photo until an administrator adds another. */
export const MAGAZINE_PHOTO = "/images/the-islander-volumes-1-2.jpg";

export const coverUrl = (supabase: SupabaseClient, path: string) => supabase.storage.from(MAGAZINE_COVERS_BUCKET).getPublicUrl(path).data.publicUrl;

/** The words on the page an administrator can change, in the order they appear. */
export const magazineWords = ["otherName", "strapline", "aboutTitle", "instagram", "buyOnline", "email", "independent", "editionsTitle", "coverSoon", "soon", "inShops", "soldOut", "past", "buyTitle", "stockistsSoon"] as const;
export type MagazineWord = (typeof magazineWords)[number];
export type MagazineWords = Record<MagazineWord, string>;

/** The page's words in one language: the administrator's where there are any, otherwise the site's own. */
export function wordsFor(t: Dictionary, locale: Locale, saved: unknown): MagazineWords {
  const mine = (saved as Partial<Record<Locale, Partial<Record<MagazineWord, unknown>>>> | null)?.[locale];
  return Object.fromEntries(magazineWords.map((k) => {
    const own = mine?.[k];
    return [k, typeof own === "string" && own.trim() ? own : format(t.magazine[k], { site: t.meta.siteName })];
  })) as MagazineWords;
}

/** Only what differs from the site's own words, so an emptied box goes back to them. */
export function changedWords(t: Dictionary, locale: Locale, typed: MagazineWords): Partial<MagazineWords> {
  const own = wordsFor(t, locale, null);
  return Object.fromEntries(magazineWords.flatMap((k) => (typed[k].trim() && typed[k].trim() !== own[k] ? [[k, typed[k].trim()]] : [])));
}

export const isEmail = (text: string) => text.length <= 254 && /^[^\s<>"@?&]+@[^\s<>"@?&]+\.[^\s<>"@?&]+$/.test(text);

/** "February 2027" from the first day of the month. */
export function monthName(day: string, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === "cy" ? ["cy-GB", "en-GB"] : "en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
}

/** An optional web address as typed: https:// is added if it was left off. Null if it isn't one. */
export function webAddress(typed: string): string | null {
  const text = typed.trim();
  if (!text) return "";
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text.replace(/^http:/i, "https:") : `https://${text}`);
    return url.protocol === "https:" && url.hostname.includes(".") && !url.username && url.href.length <= 300 ? url.href : null;
  } catch {
    return null;
  }
}

/** Pounds as typed ("5", "£5.50") to pence; "" gives null and anything else undefined. */
export function typedPence(typed: string): number | null | undefined {
  const text = typed.trim().replace(/^£\s*/, "");
  if (!text) return null;
  return /^\d{1,3}(\.\d{1,2})?$/.test(text) ? Math.round(Number(text) * 100) : undefined;
}
