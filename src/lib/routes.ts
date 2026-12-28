import type { Dictionary, Locale } from "@/lib/i18n";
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
  { slug: "jobs", key: "jobs", nav: "jobs", phase: 6, photo: "beaumaris-moorings" },
  { slug: "whats-on", key: "whatsOn", nav: "whatsOn", phase: 6, photo: "cemaes-sunset" },
  { slug: "updates", key: "updates", nav: "updates", phase: 6, photo: "menai-bridge" },
  { slug: "help", key: "help", nav: "help", phase: 9, photo: "coast-path-aberffraw" },
  { slug: "advertise", key: "advertise", nav: "advertise", phase: 5, photo: "beaumaris-beach" },
] as const satisfies readonly { slug: string; key: string; nav: string; phase: number; photo: PhotoKey }[];

export type ModuleRoute = (typeof moduleRoutes)[number];

/** Labels under `nav` in the dictionaries. */
type NavLabel = keyof Dictionary["nav"];
export type NavItem = { slug: string; nav: NavLabel | "myGuide" | "localHelp" | "radio" | "donate"; only?: "radio" | "donate" | "phone" };
type NavEntry = { slug: string; nav: NavLabel } | { group: NavLabel; items: readonly NavItem[] };

/** The main menu: sections people use most as links, the rest grouped. "phone" items have their own button on wide screens. */
export const mainNav: readonly NavEntry[] = [
  {
    group: "explore",
    items: [
      { slug: "explore-anglesey", nav: "exploreMap" },
      { slug: "places", nav: "places" },
      { slug: "eat-drink", nav: "eatDrink" },
      { slug: "sport-leisure", nav: "sport" },
      { slug: "cameras", nav: "cameras" },
      { slug: "my-guide", nav: "myGuide", only: "phone" },
    ],
  },
  { slug: "whats-on", nav: "whatsOn" },
  { slug: "travel", nav: "travel" },
  {
    group: "buySell",
    items: [
      { slug: "for-sale", nav: "forSale" },
      { slug: "freebay", nav: "freebay" },
      { slug: "account/listings/edit", nav: "postListing", only: "phone" },
    ],
  },
  {
    group: "localInfo",
    items: [
      { slug: "jobs", nav: "jobs" },
      { slug: "communities", nav: "communities" },
      { slug: "updates", nav: "updates" },
      { slug: "learn-welsh", nav: "learnWelsh" },
      { slug: "local-help", nav: "localHelp" },
      { slug: "defibrillators", nav: "defibrillators" },
      { slug: "radio", nav: "radio", only: "radio" },
      { slug: "donate", nav: "donate", only: "donate" },
      { slug: "help", nav: "help" },
    ],
  },
  {
    group: "businesses",
    items: [
      { slug: "businesses", nav: "directory" },
      { slug: "advertise", nav: "advertise" },
    ],
  },
];

/** A menu item's name. "My guide" has none here: its button shows a count. */
export const navLabel = (t: Dictionary, nav: Exclude<NavItem["nav"], "myGuide">): string =>
  nav === "localHelp" ? t.helpNear.title : nav === "radio" ? t.radio.title : nav === "donate" ? t.donations.nav : t.nav[nav];

/** True on the section's own page and any page beneath it. */
export const inSection = (pathname: string, locale: Locale, slug: string) => pathname === `/${locale}/${slug}` || pathname.startsWith(`/${locale}/${slug}/`);

/** The subfolder the site is served from ("" at a domain's root). Next.js adds it to <Link>s itself. */
export const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
/** For plain <a>, window.location, images and other paths Next.js doesn't rewrite. */
export const withBase = (path: string) => `${basePath}${path}`;

export function href(locale: Locale, path = ""): string {
  const clean = path.replace(/^\/+|\/+$/g, "");
  return clean ? `/${locale}/${clean}/` : `/${locale}/`;
}
