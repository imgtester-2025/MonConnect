// Prints the .htaccess for the site's old folder after a move: every page goes to the same page at
// the new address. Usage: node scripts/redirect.mjs https://example.wales
import { fileURLToPath } from "node:url";

export function redirectHtaccess(address) {
  const url = new URL(address);
  if (url.protocol !== "https:") throw new Error("The new address must start with https://");
  const target = (url.origin + url.pathname).replace(/\/+$/, "");
  return `RewriteEngine On
RewriteRule ^(.*)$ ${target}/$1 [R=301,L]
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.stdout.write(redirectHtaccess(process.argv[2]));
