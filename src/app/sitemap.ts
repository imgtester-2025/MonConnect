import type { MetadataRoute } from "next";
import { isPuffinCardInBuild, isRadioInBuild, publicEnv } from "@/lib/env";
import { moduleRoutes } from "@/lib/routes";

export const dynamic = "force-static";

const legalPages = ["privacy", "terms"];

export default function sitemap(): MetadataRoute.Sitemap {
  const base = publicEnv.NEXT_PUBLIC_SITE_URL;
  const paths = ["", ...moduleRoutes.map((m) => m.slug), "local-help", "marketplace-safety", "transparency", ...(isPuffinCardInBuild ? ["puffin-card"] : []), ...(isRadioInBuild ? ["radio"] : []), "founding-business", "my-guide", "app", "photo-credits"];
  return paths.map((path) => {
    const suffix = path ? `${path}/` : "";
    return {
      url: `${base}/en/${suffix}`,
      alternates: { languages: { en: `${base}/en/${suffix}`, cy: `${base}/cy/${suffix}` } },
    };
  }).concat(legalPages.map((path) => ({
    url: `${base}/en/${path}/`,
    alternates: { languages: { en: `${base}/en/${path}/`, cy: `${base}/cy/${path}/` } },
  })));
}
