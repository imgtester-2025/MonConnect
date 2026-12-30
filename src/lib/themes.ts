/** Themes for a town or village, with its landmark in the scene. */
export const placeThemeIds = [
  "amlwch", "beaumaris", "benllech", "holyhead", "llanfairpwll", "llangefni", "menai-bridge", "moelfre", "newborough", "rhosneigr",
] as const;
/** The themes there are colours and artwork for (src/app/seasons): the seasons in calendar order, the two Mônuts themes, then the places. */
export const themeIds = [
  "new-year", "st-dwynwen", "st-davids", "easter", "spring", "summer", "autumn", "halloween", "bonfire", "christmas", "monuts", "monuts-valentines",
  ...placeThemeIds,
] as const;
export type ThemeId = (typeof themeIds)[number];

/** A row of site_themes. Days are "MM-DD" and repeat every year; both are null for Easter, which moves, and for a theme with no season. */
export interface ThemeRow {
  id: string;
  yearly: boolean;
  start_day: string | null;
  end_day: string | null;
  /** Switched on by hand: shows now, up to and including this date, ahead of the yearly dates. */
  shown_until: string | null;
  /** Where the shop in the Mônuts scene leads; null while it isn't a link. */
  link_url?: string | null;
  /** Set when the dates count in one year only, the year they start in. Null repeats them every year. */
  only_year?: number | null;
}

/** First and last date, both "YYYY-MM-DD" and included. */
export interface Dates { from: string; to: string }
export interface CurrentTheme { id: ThemeId; until: string }

/** The part of the page's address that shows a theme to one visitor, for previews. */
export const previewParam = "theme";
/** Remembers the theme on this device, so the next page opens in it straight away. */
export const themeStorageKey = "mc-theme";

export function isThemeId(value: unknown): value is ThemeId {
  return themeIds.includes(value as ThemeId);
}

export function isPlaceTheme(id: ThemeId): boolean {
  return (placeThemeIds as readonly string[]).includes(id);
}

/** A theme for a business shows for one agreed run, so its dates don't come round again by themselves. */
export function isOneRun(id: ThemeId): boolean {
  return id === "monuts" || id === "monuts-valentines";
}

export function shiftDay(day: string, by: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}

/** Easter Sunday (Gregorian calendar, the "anonymous" algorithm). */
export function easterSunday(year: number): string {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return `${year}-${String(Math.floor(n / 31)).padStart(2, "0")}-${String((n % 31) + 1).padStart(2, "0")}`;
}

/** A theme's yearly dates, for the run that starts in the given year. */
export function datesIn(row: Pick<ThemeRow, "start_day" | "end_day">, year: number): Dates {
  if (!row.start_day || !row.end_day) {
    // Palm Sunday to Easter Monday.
    const sunday = easterSunday(year);
    return { from: shiftDay(sunday, -7), to: shiftDay(sunday, 1) };
  }
  return { from: `${year}-${row.start_day}`, to: `${row.end_day < row.start_day ? year + 1 : year}-${row.end_day}` };
}

/** Tidies a typed web address, adding https:// if it was left off. Null if it isn't one. The database checks it too. */
export function webAddress(typed: string): string | null {
  const text = typed.trim();
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text.replace(/^http:/i, "https:") : `https://${text}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || !url.hostname.includes(".") || url.href.length > 300) return null;
  return url.href;
}

/** Without dates of its own, only Easter can come round; any other theme is shown by hand. */
export function hasYearlyDates(row: Pick<ThemeRow, "id" | "start_day">): boolean {
  return row.start_day !== null || row.id === "easter";
}

/** The run of yearly dates that is on today, or else the next one. */
export function nextDates(row: Pick<ThemeRow, "start_day" | "end_day">, today: string): Dates {
  const year = Number(today.slice(0, 4));
  return [year - 1, year, year + 1].map((y) => datesIn(row, y)).find((d) => d.to >= today)!;
}

const length = (d: Dates) => Date.parse(d.to) - Date.parse(d.from);

/**
 * The theme to show on a day ("YYYY-MM-DD"), or null for the site's usual style. One switched on by hand comes
 * first. Where yearly dates overlap the shorter wins, so New Year shows inside Christmas.
 */
export function currentTheme(rows: readonly ThemeRow[], today: string): CurrentTheme | null {
  const known = rows.filter((r): r is ThemeRow & { id: ThemeId } => isThemeId(r.id));
  const byHand = known.find((r) => r.shown_until !== null && r.shown_until >= today);
  if (byHand) return { id: byHand.id, until: byHand.shown_until! };
  const on = known
    .filter((r) => r.yearly && hasYearlyDates(r))
    .map((r) => ({ id: r.id, dates: r.only_year ? datesIn(r, r.only_year) : nextDates(r, today) }))
    .filter(({ dates }) => dates.from <= today && dates.to >= today)
    .sort((a, b) => length(a.dates) - length(b.dates))[0];
  return on ? { id: on.id, until: on.dates.to } : null;
}

/**
 * Runs before the page is drawn, so a returning visitor never sees the usual colours flash first.
 * The remembered theme is dropped once its last day has passed.
 */
export const themeBootScript = `(function(){try{var ids=${JSON.stringify(themeIds)},p=new URLSearchParams(location.search).get("${previewParam}"),s=JSON.parse(localStorage.getItem("${themeStorageKey}")||"null"),d=new Date().toLocaleDateString("sv-SE",{timeZone:"Europe/London"}),t=ids.indexOf(p)>=0?p:s&&s.until>=d&&ids.indexOf(s.id)>=0?s.id:null;if(t)document.documentElement.dataset.theme=t}catch(e){}})()`;
