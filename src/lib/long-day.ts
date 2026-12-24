import type { Locale } from "@/lib/i18n";

// Many browsers have no Welsh date names and quietly fall back to English, so they're written out here.
const days = ["Dydd Sul", "Dydd Llun", "Dydd Mawrth", "Dydd Mercher", "Dydd Iau", "Dydd Gwener", "Dydd Sadwrn"];
export const welshMonths = ["Ionawr", "Chwefror", "Mawrth", "Ebrill", "Mai", "Mehefin", "Gorffennaf", "Awst", "Medi", "Hydref", "Tachwedd", "Rhagfyr"];

/** "Tuesday 22 December", or "Dydd Mawrth 22 Rhagfyr", for the UK day. */
export function longDay(now: Date, locale: Locale): string {
  if (locale === "en") return new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/London" }).format(now);
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Europe/London" }).format(now).split("-").map(Number);
  return `${days[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${welshMonths[m - 1]}`;
}
