import type { MetadataRoute } from "next";
import { puffinCardInBuild } from "@/lib/env";
import { siteNames } from "@/lib/i18n/config";
import { withBase } from "@/lib/routes";

export const dynamic = "force-static";

/**
 * The installable app's manifest. Every path goes through withBase() so the app works from a
 * subfolder (the IONOS demo) as well as from a domain's root. The manifest has one language, so
 * names are bilingual and start_url is "/", which opens in the visitor's saved or browser language.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: withBase("/"),
    name: `${siteNames.en} / ${siteNames.cy}`,
    short_name: siteNames.en,
    description: "Travel, local life and community for Anglesey. Teithio, bywyd lleol a chymuned i Ynys Môn.",
    lang: "en-GB",
    dir: "ltr",
    start_url: withBase("/"),
    scope: withBase("/"),
    display: "standalone",
    orientation: "portrait",
    background_color: "#f1f9fc",
    theme_color: "#0b3954",
    categories: ["travel", "lifestyle", "news"],
    icons: [
      { src: withBase("/icons/icon-192.png"), sizes: "192x192", type: "image/png", purpose: "any" },
      { src: withBase("/icons/icon-512.png"), sizes: "512x512", type: "image/png", purpose: "any" },
      { src: withBase("/icons/maskable-512.png"), sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: withBase("/icon.svg"), sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
    shortcuts: [
      { name: "Travel / Teithio", url: withBase("/en/travel/"), icons: [{ src: withBase("/icons/icon-192.png"), sizes: "192x192" }] },
      { name: "What's on / Beth Sydd Ymlaen", url: withBase("/en/whats-on/"), icons: [{ src: withBase("/icons/icon-192.png"), sizes: "192x192" }] },
      ...(puffinCardInBuild === "on" ? [{ name: "Puffin Card / Cerdyn Pâl", url: withBase("/en/account/puffin-card/"), icons: [{ src: withBase("/icons/icon-192.png"), sizes: "192x192" }] }] : []),
    ],
  };
}
