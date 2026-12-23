import type { Locale } from "@/lib/i18n";
import type { PhotoKey } from "@/lib/photos";

/** Module routes, their dictionary keys and the build phase that delivers them (spec §13). */
export const moduleRoutes = [
  { slug: "travel", key: "travel", nav: "travel", phase: 7, photo: "holyhead-breakwater" },
  { slug: "eat-drink", key: "eatDrink", nav: "eatDrink", phase: 6, photo: "cemaes-harbour" },
  { slug: "places", key: "places", nav: "places", phase: 6, photo: "beaumaris-castle" },
  { slug: "sport-leisure", key: "sport", nav: "sport", phase: 6, photo: "rhosneigr" },
  { slug: "freebay", key: "freebay", nav: "freebay", phase: 4, photo: "beaumaris-moorings" },
  { slug: "for-sale", key: "forSale", nav: "forSale", phase: 4, photo: "rhosneigr" },
  { slug: "businesses", key: "businesses", nav: "businesses", phase: 5, photo: "beaumaris-seafront" },
  { slug: "communities", key: "communities", nav: "communities", phase: 6, photo: "benllech" },
  { slug: "whats-on", key: "whatsOn", nav: "whatsOn", phase: 6, photo: "cemaes-sunset" },
  { slug: "updates", key: "updates", nav: "updates", phase: 6, photo: "menai-bridge" },
  { slug: "help", key: "help", nav: "help", phase: 9, photo: "coast-path-aberffraw" },
  { slug: "advertise", key: "advertise", nav: "advertise", phase: 5, photo: "beaumaris-beach" },
] as const satisfies readonly { slug: string; key: string; nav: string; phase: number; photo: PhotoKey }[];

export type ModuleRoute = (typeof moduleRoutes)[number];
export const primaryNav = moduleRoutes.slice(0, 10);

/** The subfolder the site is served from ("" at a domain's root). Next.js adds it to <Link>s itself. */
export const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
/** For plain <a>, window.location, images and other paths Next.js doesn't rewrite. */
export const withBase = (path: string) => `${basePath}${path}`;

export function href(locale: Locale, path = ""): string {
  const clean = path.replace(/^\/+|\/+$/g, "");
  return clean ? `/${locale}/${clean}/` : `/${locale}/`;
}
