import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { pageAlternates, recordUrls } from "@/lib/page-meta";

const pages = join(process.cwd(), "src/app/[locale]");
const source = (path: string) => readFileSync(join(pages, path), "utf8");

describe("search engines", () => {
  it("gives each page one address and both languages", () => {
    expect(pageAlternates("cy", "travel")).toEqual({ canonical: "/cy/travel/", languages: { en: "/en/travel/", cy: "/cy/travel/" } });
    expect(pageAlternates("en").canonical).toBe("/en/");
  });
  it("keeps only the record in a record page's address", () => {
    const urls = recordUrls("business", "slug", "a&b");
    expect(urls.en).toMatch(/\/en\/business\/\?slug=a%26b$/);
    expect(urls.cy).toMatch(/\/cy\/business\/\?slug=a%26b$/);
  });
  it("has the web host send an address for every page whose record loads in the browser", () => {
    const files = readdirSync(join(process.cwd(), "src/components"), { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx"));
    const paths = files.flatMap((f) => [...readFileSync(join(process.cwd(), "src/components", f), "utf8").matchAll(/usePageMeta\(\{ locale, path: "([^"]+)"/g)].map((m) => m[1]));
    const rule = readFileSync(join(process.cwd(), "public/.htaccess"), "utf8").match(/\(\?:en\|cy\)\/\(\?:(place\|[^)]+)\)/)?.[1].split("|") ?? [];
    expect(paths.length).toBeGreaterThan(5);
    expect(rule.sort()).toEqual(paths.sort());
  });
  it("keeps private pages out of search results", () => {
    for (const page of ["account/layout.tsx", "member/page.tsx", "search/page.tsx", "offline/page.tsx", "donate/setup/page.tsx", "pass/page.tsx", "pass/scan/page.tsx", "register-interest/manage/page.tsx", "register-interest/verify/page.tsx"]) {
      expect(source(page), page).toMatch(/robots: \{ index: false/);
    }
    const admin = readdirSync(join(pages, "admin"), { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith("page.tsx"));
    expect(admin.length).toBeGreaterThan(10);
    for (const page of admin) expect(source(join("admin", page)), page).toContain("adminMetadata");
  });
});
