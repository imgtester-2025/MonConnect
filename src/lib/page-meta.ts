import type { Metadata } from "next";
import { publicEnv } from "@/lib/env";
import { locales, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";

/** A page's own address and its English and Welsh versions, for search engines. */
export function pageAlternates(locale: Locale, path = ""): NonNullable<Metadata["alternates"]> {
  return { canonical: href(locale, path), languages: { en: href("en", path), cy: href("cy", path) } };
}

/** The same for a page whose record comes from its query (?id= or ?slug=), as full addresses. Any other parameters are dropped. */
export function recordUrl(locale: Locale, path: string, key: "id" | "slug", value: string): string {
  return `${publicEnv.NEXT_PUBLIC_SITE_URL.replace(/\/+$/, "")}${href(locale, path)}?${key}=${encodeURIComponent(value)}`;
}

export function recordUrls(path: string, key: "id" | "slug", value: string): Record<Locale, string> {
  return Object.fromEntries(locales.map((l) => [l, recordUrl(l, path, key, value)])) as Record<Locale, string>;
}
