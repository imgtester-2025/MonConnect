import { describe, expect, it } from "vitest";
import { inSection, mainNav, moduleRoutes } from "@/lib/routes";

describe("main menu", () => {
  const slugs = mainNav.flatMap((entry) => ("group" in entry ? entry.items.map((i) => i.slug) : [entry.slug]));

  it("keeps every section reachable, once", () => {
    for (const { slug } of moduleRoutes) expect(slugs, slug).toContain(slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });
  it("matches whole sections only", () => {
    expect(inSection("/en/places/", "en", "places")).toBe(true);
    expect(inSection("/en/whats-on/submit/", "en", "whats-on")).toBe(true);
    expect(inSection("/en/places-other/", "en", "places")).toBe(false);
  });
});
