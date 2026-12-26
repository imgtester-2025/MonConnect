"use client";

import { useEffect } from "react";
import { getDictionary, type Locale } from "@/lib/i18n";
import { recordUrls } from "@/lib/page-meta";

/** Longest description worth sending; search engines cut it at about this length. */
const DESCRIPTION_MAX = 160;

function tag(name: "link" | "meta", attributes: Record<string, string>): HTMLElement {
  const el = document.createElement(name);
  for (const [k, v] of Object.entries(attributes)) el.setAttribute(k, v);
  document.head.append(el);
  return el;
}

/** Asks search engines not to list this address while `on`, such as one carrying a private link. */
export function useNoIndex(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const robots = tag("meta", { name: "robots", content: "noindex" });
    return () => robots.remove();
  }, [on]);
}

/**
 * Gives a page whose record loads in the browser its own title, description and address, so browser tabs and
 * search results name the place, business or event. `title` is undefined while loading, and null when
 * there is nothing for search engines to list (not found, or a private view).
 */
export function usePageMeta({ locale, path, param, value, title, description }: {
  locale: Locale; path: string; param: "id" | "slug"; value: string | null; title: string | null | undefined; description?: string | null;
}) {
  useNoIndex(title === null);
  useEffect(() => {
    if (!title || !value) return;
    const before = document.title;
    const full = `${title} | ${getDictionary(locale).meta.siteName}`;
    document.title = full;
    const urls = recordUrls(path, param, value);
    const added = [
      tag("link", { rel: "canonical", href: urls[locale] }),
      ...Object.entries(urls).map(([lang, url]) => tag("link", { rel: "alternate", hreflang: lang, href: url })),
    ];
    const summary = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    const summaryBefore = summary?.content;
    const text = (description ?? "").replace(/\s+/g, " ").trim();
    const mine = text.length > DESCRIPTION_MAX ? `${text.slice(0, DESCRIPTION_MAX - 1).trimEnd()}…` : text;
    if (summary && mine) summary.content = mine;
    return () => {
      added.forEach((el) => el.remove());
      // On the way to another page Next.js may have set the new title already; leave that alone.
      if (document.title === full) document.title = before;
      if (summary && mine && summary.content === mine) summary.content = summaryBefore ?? "";
    };
  }, [locale, path, param, value, title, description]);
}
