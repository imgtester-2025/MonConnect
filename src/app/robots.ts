import type { MetadataRoute } from "next";
import { publicEnv, searchEnginesAllowed } from "@/lib/env";

export const dynamic = "force-static";

/**
 * Nothing is blocked here, even while search engines are kept out: a page they may not read is a page whose
 * "noindex" they never see, and they can still list its address. The pages themselves say noindex.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/" },
    ...(searchEnginesAllowed ? { sitemap: `${publicEnv.NEXT_PUBLIC_SITE_URL.replace(/\/+$/, "")}/sitemap.xml` } : {}),
  };
}
