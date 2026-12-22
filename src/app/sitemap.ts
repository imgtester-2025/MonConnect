import type { MetadataRoute } from "next";
import { isPuffinCardInBuild, publicEnv } from "@/lib/env";
import { moduleRoutes } from "@/lib/routes";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = publicEnv.NEXT_PUBLIC_SITE_URL;
  const paths = ["", ...moduleRoutes.map((m) => m.slug), "marketplace-safety", "transparency", ...(isPuffinCardInBuild ? ["puffin-card"] : []), "my-guide", "app", "photo-credits"];
  return paths.map((path) => {
    const suffix = path ? `${path}/` : "";
    return {
      url: `${base}/en/${suffix}`,
      alternates: { languages: { en: `${base}/en/${suffix}`, cy: `${base}/cy/${suffix}` } },
    };
  });
}
