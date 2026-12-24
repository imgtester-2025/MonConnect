import type { MetadataRoute } from "next";
import { isDemoEnvironment, publicEnv } from "@/lib/env";

export const dynamic = "force-static";

export default function robots(): MetadataRoute.Robots {
  // Search engines are kept out until the site launches.
  if (isDemoEnvironment) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/en/account/", "/cy/account/", "/en/admin/", "/cy/admin/", "/en/donate/setup/", "/cy/donate/setup/"] },
    sitemap: `${publicEnv.NEXT_PUBLIC_SITE_URL}/sitemap.xml`,
  };
}
