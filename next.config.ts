import type { NextConfig } from "next";

// Static export: the build produces plain files in out/ that IONOS web hosting
// serves directly. Dynamic work happens in Supabase (database, auth, storage,
// Edge Functions, scheduled jobs). See ARCHITECTURE.md.
// The demo can live in a subfolder (e.g. https://example.co.uk/monconnect): the folder is taken
// from NEXT_PUBLIC_SITE_URL and becomes the base path for every page and file.
const basePath = new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").pathname.replace(/\/+$/, "");

const nextConfig: NextConfig = {
  output: "export",
  basePath: basePath || undefined,
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
  trailingSlash: true,
  images: { unoptimized: true },
  poweredByHeader: false,
};

export default nextConfig;
