import type { Locale } from "@/lib/i18n";

// Welsh counts these pairs as letters of their own, each after its first letter: Crwydro comes before Chwaraeon.
// Browsers without Welsh sorting (Chrome among them) miss this and would disagree with the built page, so it is done here.
// "ng" is left as two letters, which is right for place names such as Bangor and Llangefni.
const welshPairs = /ch|dd|ff|ll|ph|rh|th/g;
const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const welshKey = (s: string) => plain(s).replace(welshPairs, (pair) => `${pair[0]}\uffff`);

export function compareLabels(a: string, b: string, locale: Locale): number {
  if (locale === "cy") {
    const [x, y] = [welshKey(a), welshKey(b)];
    if (x !== y) return x < y ? -1 : 1;
  }
  return a.localeCompare(b, "en");
}

const isOther = (item: unknown) => (Array.isArray(item) ? item[0] : item) === "other";

/** Choices from A to Z by the label shown, in the page's language. "Other" stays at the end. */
export function byLabel<T>(items: readonly T[], label: (item: T) => string, locale: Locale): T[] {
  return [...items].sort((a, b) => Number(isOther(a)) - Number(isOther(b)) || compareLabels(label(a), label(b), locale));
}

/** The same for rows that carry a name in both languages. */
export function byName<T extends { name_en: string; name_cy: string | null }>(items: readonly T[], locale: Locale): T[] {
  return byLabel(items, (n) => (locale === "cy" && n.name_cy) || n.name_en, locale);
}
