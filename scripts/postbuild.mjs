// Adjusts out/.htaccess when the site is built for a subfolder (NEXT_PUBLIC_SITE_URL with a path):
// the 404 page lives inside the folder, and HSTS must not reach the rest of someone else's domain.
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const site = new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000");
const base = site.pathname.replace(/\/+$/, "");
const file = "out/.htaccess";
if (base && existsSync(file)) {
  const s = readFileSync(file, "utf8")
    .replace(/^ErrorDocument 404 \/404\.html$/m, `ErrorDocument 404 ${base}/404.html`)
    .replace(/max-age=31536000; includeSubDomains/, "max-age=31536000");
  writeFileSync(file, s);
  console.log(`postbuild: .htaccess set for ${base}/`);
}

// On its own domain, send www (or the bare name) to the one address in NEXT_PUBLIC_SITE_URL. Sign-in,
// saved places and the Edge Functions' allowed origins all belong to a single address.
if (!base && site.protocol === "https:" && existsSync(file)) {
  const other = site.hostname.startsWith("www.") ? site.hostname.slice(4) : `www.${site.hostname}`;
  const s = readFileSync(file, "utf8").replace(
    "  RewriteEngine On\n",
    `  RewriteEngine On\n  RewriteCond %{HTTP_HOST} ^${other.replaceAll(".", "\\.")}$ [NC]\n  RewriteRule ^ ${site.origin}%{REQUEST_URI} [L,R=301]\n`,
  );
  writeFileSync(file, s);
  console.log(`postbuild: ${other} goes to ${site.hostname}`);
}
