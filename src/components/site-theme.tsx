"use client";

import { useEffect, useSyncExternalStore } from "react";
import { localDay } from "@/lib/events";
import { getSupabase } from "@/lib/supabase/client";
import { currentTheme, isThemeId, previewParam, themeStorageKey, type ThemeRow } from "@/lib/themes";

let shopLink: string | null = null;
const shopListeners = new Set<() => void>();

/** Reads the administrator's choices and shows today's theme. Call it again after changing one. */
export async function refreshTheme(): Promise<void> {
  const supabase = getSupabase();
  if (!supabase) return;
  const { data, error } = await supabase.from("site_themes").select("*");
  // If it can't be read, the page keeps the theme it opened with.
  if (error) return;
  shopLink = (data as ThemeRow[]).find((r) => r.id === "monuts")?.link_url ?? null;
  shopListeners.forEach((changed) => changed());
  const theme = currentTheme(data as ThemeRow[], localDay(new Date().toISOString()));
  try {
    if (theme) window.localStorage.setItem(themeStorageKey, JSON.stringify(theme));
    else window.localStorage.removeItem(themeStorageKey);
  } catch {
    // Private windows can refuse storage; the theme still shows on this page.
  }
  // A preview link wins on the page it opened.
  if (isThemeId(new URLSearchParams(window.location.search).get(previewParam))) return;
  if (theme) document.documentElement.dataset.theme = theme.id;
  else delete document.documentElement.dataset.theme;
}

export function SiteTheme() {
  useEffect(() => void refreshTheme(), []);
  return null;
}

const onShopLink = (changed: () => void) => {
  shopListeners.add(changed);
  return () => void shopListeners.delete(changed);
};

/** Lies over the shop in the Mônuts scene (seasons.css shows it there only), once an administrator has set its address. */
export function ShopLink({ label }: { label: string }) {
  const link = useSyncExternalStore(onShopLink, () => shopLink, () => null);
  return link && <a className="season-shop" href={link} target="_blank" rel="noopener noreferrer" aria-label={label} />;
}

const never = () => () => {};

/** A short flurry down the opening photograph: snow, leaves, petals. Decorative, and only drawn when a theme has one. */
export function SeasonFall() {
  const inBrowser = useSyncExternalStore(never, () => true, () => false);
  if (!inBrowser) return null;
  return (
    <div aria-hidden="true" className="season-fall">
      {Array.from({ length: 18 }, (_, i) => (
        <i key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${((i * 7) % 12) / 10}s`, scale: `${0.6 + ((i * 5) % 7) / 10}` }} />
      ))}
    </div>
  );
}
