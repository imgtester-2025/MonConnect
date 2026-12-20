// Adjusts out/.htaccess when the site is built for a subfolder (NEXT_PUBLIC_SITE_URL with a path):
// the 404 page lives inside the folder, and HSTS must not reach the rest of someone else's domain.
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const base = new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").pathname.replace(/\/+$/, "");
const file = "out/.htaccess";
if (base && existsSync(file)) {
  const s = readFileSync(file, "utf8")
    .replace(/^ErrorDocument 404 \/404\.html$/m, `ErrorDocument 404 ${base}/404.html`)
    .replace(/max-age=31536000; includeSubDomains/, "max-age=31536000");
  writeFileSync(file, s);
  console.log(`postbuild: .htaccess set for ${base}/`);
}
