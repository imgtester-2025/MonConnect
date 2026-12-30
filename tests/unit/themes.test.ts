import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { currentTheme, datesIn, easterSunday, nextDates, themeIds, webAddress, type ThemeRow } from "@/lib/themes";

const row = (id: string, start_day: string | null, end_day: string | null, more: Partial<ThemeRow> = {}): ThemeRow =>
  ({ id, start_day, end_day, yearly: true, shown_until: null, ...more });
const christmas = row("christmas", "12-01", "01-06");
const newYear = row("new-year", "12-31", "01-01");
const easter = row("easter", null, null);

it("tidies the shop's web address and refuses anything else", () => {
  expect(webAddress(" www.example.co.uk/shop ")).toBe("https://www.example.co.uk/shop");
  expect(webAddress("http://example.org")).toBe("https://example.org/");
  for (const bad of ["", "shop", "javascript:alert(1)", "ftp://example.org", "https://me:pw@example.org"]) expect(webAddress(bad), bad).toBeNull();
});

describe("which theme shows", () => {
  it("shows the usual style outside every theme's dates, and when nothing is switched on", () => {
    expect(currentTheme([christmas, newYear, easter], "2026-11-30")).toBeNull();
    expect(currentTheme([christmas, newYear, easter], "2027-01-07")).toBeNull();
    expect(currentTheme([{ ...christmas, yearly: false }], "2026-12-24")).toBeNull();
    expect(currentTheme([], "2026-12-24")).toBeNull();
  });
  it("includes the first and last days, across the end of the year", () => {
    expect(currentTheme([christmas], "2026-12-01")).toEqual({ id: "christmas", until: "2027-01-06" });
    expect(currentTheme([christmas], "2027-01-06")).toEqual({ id: "christmas", until: "2027-01-06" });
  });
  it("lets the shorter theme show where yearly dates overlap", () => {
    expect(currentTheme([christmas, newYear], "2026-12-30")?.id).toBe("christmas");
    expect(currentTheme([christmas, newYear], "2026-12-31")).toEqual({ id: "new-year", until: "2027-01-01" });
    expect(currentTheme([christmas, newYear], "2027-01-02")?.id).toBe("christmas");
  });
  it("puts a theme shown by hand first, then goes back on its own", () => {
    const summer = row("summer", "07-01", "08-31", { yearly: false, shown_until: "2026-12-25" });
    expect(currentTheme([christmas, summer], "2026-12-25")).toEqual({ id: "summer", until: "2026-12-25" });
    expect(currentTheme([christmas, summer], "2026-12-26")?.id).toBe("christmas");
    expect(currentTheme([summer], "2026-12-26")).toBeNull();
  });
  it("shows a theme with no season only by hand", () => {
    expect(currentTheme([row("monuts", null, null)], easterSunday(2027))).toBeNull();
    const shown = row("monuts", null, null, { yearly: false, shown_until: "2027-01-02" });
    expect(currentTheme([christmas, shown], "2027-01-02")).toEqual({ id: "monuts", until: "2027-01-02" });
    expect(currentTheme([christmas, shown], "2027-01-03")?.id).toBe("christmas");
  });
  it("runs Mônuts through February once, with the Valentine's version inside it", () => {
    const rows = [row("monuts", "02-01", "02-22", { only_year: 2027 }), row("monuts-valentines", "02-08", "02-14", { only_year: 2027 }), row("st-davids", "02-23", "03-01")];
    const on = (day: string) => currentTheme(rows, day)?.id ?? null;
    expect(["2027-01-31", "2027-02-01", "2027-02-07", "2027-02-08", "2027-02-14", "2027-02-15", "2027-02-22", "2027-02-23"].map(on))
      .toEqual([null, "monuts", "monuts", "monuts-valentines", "monuts-valentines", "monuts", "monuts", "st-davids"]);
    expect([on("2026-02-10"), on("2028-02-10")]).toEqual([null, null]);
  });
  it("ignores a theme this version of the site has no artwork for", () => {
    expect(currentTheme([row("carnival", "01-01", "12-31")], "2026-06-01")).toBeNull();
  });
  it("follows Easter", () => {
    expect([2024, 2025, 2026, 2027, 2028, 2038].map(easterSunday)).toEqual(["2024-03-31", "2025-04-20", "2026-04-05", "2027-03-28", "2028-04-16", "2038-04-25"]);
    expect(datesIn(easter, 2027)).toEqual({ from: "2027-03-21", to: "2027-03-29" });
    expect(nextDates(easter, "2027-03-30")).toEqual({ from: "2028-04-09", to: "2028-04-17" });
  });
});

const dir = join(__dirname, "../../src/app/seasons");
const css = readFileSync(join(dir, "seasons.css"), "utf8");
const palette = (id: string) => {
  const block = css.match(new RegExp(`\\[data-theme="${id}"\\] \\{([^}]*)\\}`))![1];
  return Object.fromEntries([...block.matchAll(/--color-([a-z0-9-]+): (#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
};
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe.each(themeIds)("%s", (id) => {
  const p = { ...palette(id), white: "#ffffff" } as Record<string, string>;
  it("sets the same colours as every other theme", () => {
    expect(Object.keys(palette(id))).toEqual(Object.keys(palette("christmas")));
  });
  it("keeps text readable (WCAG AA)", () => {
    const pairs = [
      ...["sea-950", "sea-900", "sea-800", "sea-700", "teal-700", "teal-600"].map((c) => ["white", c]),
      ...["sea-50", "sea-100", "sun-300", "sun-400"].map((c) => [c, "sea-950"]),
      ...["sun-300", "sun-400", "sand-100", "sand-200", "sea-100", "mint-100"].map((c) => ["sea-900", c]),
      ...["sea-50", "teal-100", "sand-100", "mint-100"].map((c) => ["teal-700", c]),
    ];
    for (const [a, b] of pairs) expect(contrast(p[a], p[b]), `${a} on ${b}`).toBeGreaterThanOrEqual(4.5);
  });
  it("has its artwork", () => {
    const files = readdirSync(dir).filter((f) => f.startsWith(`${id}-`));
    // The Mônuts themes leave the logo as it is.
    for (const part of ["garland", "scene", ...(id.startsWith("monuts") ? [] : ["badge"])]) expect(files).toContain(`${id}-${part}.svg`);
  });
});

it("names only artwork that exists", () => {
  for (const [, file] of css.matchAll(/url\("\.\/([^"]+)"\)/g)) expect(existsSync(join(dir, file)), file).toBe(true);
});
it("has a database row for every theme", () => {
  const migrations = join(__dirname, "../../supabase/migrations");
  const inserts = readdirSync(migrations).flatMap((f) => readFileSync(join(migrations, f), "utf8").match(/insert into public\.site_themes [^;]*;/g) ?? []).join("\n");
  expect([...inserts.matchAll(/^ {2}\('([a-z-]+)', /gm)].map((m) => m[1]).sort()).toEqual([...themeIds].sort());
});
