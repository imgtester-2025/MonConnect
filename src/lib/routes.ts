import type { Locale } from "@/lib/i18n";

/** Module routes, their dictionary keys and the build phase that delivers them (spec §13). */
export const moduleRoutes = [
  { slug: "travel", key: "travel", nav: "travel", phase: 7 },
  { slug: "eat-drink", key: "eatDrink", nav: "eatDrink", phase: 6 },
  { slug: "places", key: "places", nav: "places", phase: 6 },
  { slug: "freebay", key: "freebay", nav: "freebay", phase: 4 },
  { slug: "for-sale", key: "forSale", nav: "forSale", phase: 4 },
  { slug: "businesses", key: "businesses", nav: "businesses", phase: 5 },
  { slug: "whats-on", key: "whatsOn", nav: "whatsOn", phase: 6 },
  { slug: "updates", key: "updates", nav: "updates", phase: 6 },
  { slug: "help", key: "help", nav: "help", phase: 9 },
  { slug: "advertise", key: "advertise", nav: "advertise", phase: 5 },
] as const;

export type ModuleRoute = (typeof moduleRoutes)[number];
export const primaryNav = moduleRoutes.slice(0, 8);

export function href(locale: Locale, path = ""): string {
  const clean = path.replace(/^\/+|\/+$/g, "");
  return clean ? `/${locale}/${clean}/` : `/${locale}/`;
}
