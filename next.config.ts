import type { NextConfig } from "next";

// Static export: the build produces plain files in out/ that IONOS web hosting
// serves directly. Dynamic work happens in Supabase (database, auth, storage,
// Edge Functions, scheduled jobs). See ARCHITECTURE.md.
const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  poweredByHeader: false,
};

export default nextConfig;
