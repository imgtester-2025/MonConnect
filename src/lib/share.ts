import type { Metadata } from "next";
import { publicEnv } from "@/lib/env";
import { getDictionary, type Dictionary, type Locale } from "@/lib/i18n";
import { siteNames } from "@/lib/i18n/config";
import type { PhotoKey } from "@/lib/photos";

/**
 * The pictures shown when a page is shared on Facebook, WhatsApp and the like: one for each main page
 * in each language, in public/images/share. After changing a title or photo here, or a title in the
 * dictionaries, run `npm run share-pictures`; a unit test says when that is needed.
 */
export const SHARE_SIZE = { width: 1200, height: 630 };

interface SharePage { photo: PhotoKey; title: (t: Dictionary) => string }

export const sharePages = {
  home: { photo: "south-stack-thrift", title: (t) => t.home.heroTitle },
  advertise: { photo: "beaumaris-seafront", title: (t) => t.business.advertise.title },
  app: { photo: "rhosneigr", title: (t) => t.app.page.title },
  businesses: { photo: "beaumaris-seafront", title: (t) => t.business.directory.title },
  cameras: { photo: "cemaes-harbour", title: (t) => t.travel.cameras.title },
  communities: { photo: "benllech", title: (t) => t.community.title },
  defibrillators: { photo: "beaumaris-seafront", title: (t) => t.defibs.title },
  "eat-drink": { photo: "cemaes-harbour", title: (t) => t.places.eat.title },
  "explore-anglesey": { photo: "south-stack", title: (t) => t.spots.title },
  "for-sale": { photo: "rhosneigr", title: (t) => t.modules.forSale.title },
  "founding-business": { photo: "cemaes-harbour", title: (t) => t.founding.page.title },
  freebay: { photo: "benllech", title: (t) => t.modules.freebay.title },
  help: { photo: "coast-path-aberffraw", title: (t) => t.legal.help.title },
  jobs: { photo: "holyhead-breakwater", title: (t) => t.jobs.title },
  "learn-welsh": { photo: "menai-bridge", title: (t) => t.welsh.title },
  "local-help": { photo: "menai-bridge", title: (t) => t.helpNear.title },
  "local-history": { photo: "beaumaris-castle", title: (t) => t.history.title },
  places: { photo: "beaumaris-castle", title: (t) => t.places.visit.title },
  radio: { photo: "cemaes-sunset", title: (t) => t.radio.title },
  "sport-leisure": { photo: "rhosneigr", title: (t) => t.places.sport.title },
  "story-of-welsh": { photo: "coast-path-aberffraw", title: (t) => t.welsh.story.title },
  "the-islander": { photo: "menai-bridge", title: (t) => t.magazine.title },
  travel: { photo: "holyhead-breakwater", title: (t) => t.travel.title },
  updates: { photo: "menai-bridge", title: (t) => t.news.updates.title },
  "whats-on": { photo: "cemaes-sunset", title: (t) => t.news.whatsOn.title },
} satisfies Record<string, SharePage>;

export type ShareKey = keyof typeof sharePages;

export const shareTitle = (key: ShareKey, locale: Locale) => sharePages[key].title(getDictionary(locale));
export const shareFile = (key: ShareKey, locale: Locale) => `/images/share/${key}-${locale}.jpg`;

/**
 * Sharing details for a page: spread into its metadata. Next.js fills in the title and description from
 * the page's own. A page that says nothing gets the home picture from the layout.
 */
export function sharing(locale: Locale, key: ShareKey = "home"): Pick<Metadata, "openGraph" | "twitter"> {
  const image = {
    // Sharing sites need the full address.
    url: `${publicEnv.NEXT_PUBLIC_SITE_URL.replace(/\/+$/, "")}${shareFile(key, locale)}`,
    ...SHARE_SIZE,
    type: "image/jpeg",
    alt: `${shareTitle(key, locale)} | ${siteNames[locale]}`,
  };
  return {
    openGraph: {
      siteName: siteNames[locale],
      locale: locale === "cy" ? "cy_GB" : "en_GB",
      alternateLocale: locale === "cy" ? "en_GB" : "cy_GB",
      type: "website",
      images: [image],
    },
    twitter: { card: "summary_large_image", images: [image] },
  };
}
