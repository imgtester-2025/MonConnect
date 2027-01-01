import type { MetadataRoute } from "next";
import busRoutes from "../../public/data/bus/routes.json";
import { botCheckInBuild, charityInBuild, islanderInBuild, marketsInBuild, puffinCardInBuild, searchEnginesAllowed, publicEnv } from "@/lib/env";
import { locales } from "@/lib/i18n";
import { pageOpen } from "@/lib/marketplace/open";
import { recordUrls } from "@/lib/page-meta";
import { href, moduleRoutes } from "@/lib/routes";
import { recordPages, type RecordPage } from "@/lib/sitemap-records";

export const dynamic = "force-static";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (!searchEnginesAllowed) return [];
  const base = publicEnv.NEXT_PUBLIC_SITE_URL.replace(/\/+$/, "");
  const paths = ["", ...moduleRoutes.map((m) => m.slug).filter((slug) => pageOpen(slug, marketsInBuild)), "explore-anglesey", "local-help", "local-history", "learn-welsh", "story-of-welsh", "defibrillators", "cameras", "marketplace-safety", ...(charityInBuild ? ["transparency"] : []), ...(islanderInBuild ? ["the-islander"] : []), ...(puffinCardInBuild !== "off" ? ["puffin-card"] : []), ...(botCheckInBuild ? ["feedback"] : []), "founding-business", "my-guide", "app", "photo-credits", "privacy", "terms"];
  const routes: RecordPage[] = busRoutes.routes.map((r) => ({ path: "bus-route", param: "id", value: r.id }));
  const pages = [
    ...paths.map((path) => ({ en: `${base}${href("en", path)}`, cy: `${base}${href("cy", path)}` })),
    ...[...(await recordPages()), ...routes].map((r) => recordUrls(r.path, r.param, r.value)),
  ];
  // Each language is a page of its own, and each names the other.
  return pages.flatMap((languages) => locales.map((l) => ({ url: languages[l], alternates: { languages } })));
}
