import type { SupabaseClient } from "@supabase/supabase-js";
import type { Locale } from "@/lib/i18n";

export const editionStatuses = ["coming", "in_shops", "past"] as const;
export type EditionStatus = (typeof editionStatuses)[number];

/** The Islander's page, from public.magazine_page(). Null while it is switched off. */
export interface MagazinePage {
  instagram_url: string | null;
  buy_url: string | null;
  price_pence: number | null;
  about_en: string | null;
  about_cy: string | null;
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
