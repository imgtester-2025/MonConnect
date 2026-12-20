import type { MetadataRoute } from "next";
import { isDemoEnvironment, publicEnv } from "@/lib/env";

export const dynamic = "force-static";

export default function robots(): MetadataRoute.Robots {
  // The demonstration build is never indexed as if it were the live service.
  if (isDemoEnvironment) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/en/account/", "/cy/account/", "/en/admin/", "/cy/admin/"] },
    sitemap: `${publicEnv.NEXT_PUBLIC_SITE_URL}/sitemap.xml`,
  };
}
