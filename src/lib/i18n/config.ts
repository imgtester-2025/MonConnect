export const locales = ["en", "cy"] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = "en";

/** The site's name in each language. It is a name, so the Welsh stays unmutated ("i Helo Môn"). */
export const siteNames: Record<Locale, string> = { en: "Hello Anglesey", cy: "Helo Môn" };

export function isLocale(value: string | undefined | null): value is Locale {
  return value === "en" || value === "cy";
}

/**
 * Picks a locale from an Accept-Language header. Welsh is chosen only when the
 * visitor's browser ranks it above English; otherwise English is the default.
 */
export function negotiateLocale(acceptLanguage: string | null | undefined): Locale {
  if (!acceptLanguage) return defaultLocale;
  const ranked = acceptLanguage
    .split(",")
    .map((part) => {
      const [tag, ...params] = part.trim().toLowerCase().split(";");
      const q = params.find((p) => p.trim().startsWith("q="));
      return { lang: tag.split("-")[0], q: q ? Number(q.trim().slice(2)) || 0 : 1 };
    })
    .filter((entry) => entry.lang)
    .sort((a, b) => b.q - a.q);
  for (const { lang } of ranked) {
    if (isLocale(lang)) return lang;
  }
  return defaultLocale;
}

/** Swaps the locale segment of a path, e.g. /en/travel -> /cy/travel, keeping any query string and anchor. */
export function switchLocalePath(pathname: string, target: Locale, query = "", hash = ""): string {
  const parts = pathname.split("/");
  const swapped = isLocale(parts[1])
    ? ["", target, ...parts.slice(2)].join("/")
    : `/${target}${pathname === "/" ? "" : pathname}`;
  return swapped + (query && `?${query}`) + hash;
}
