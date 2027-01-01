// Reads the administrator's switches from Supabase before a build, because a static page can't change
// its own search-engine rules or app manifest later. Prints NEXT_PUBLIC_* lines for $GITHUB_ENV.
// If Supabase can't be reached it fails, so the site already online stays as it is: guessing
// here could take the site out of search results.
// Usage: SUPABASE_URL=… SUPABASE_PUBLISHABLE_KEY=… node scripts/site-state.mjs >> "$GITHUB_ENV"
import { pathToFileURL } from "node:url";

export function buildSettings(flags, menu = {}) {
  if (!flags?.length) throw new Error("feature_flags has no rows");
  // A switch may not exist yet on the deploy that introduces it.
  const flag = (key, before) => flags.find((f) => f.key === key)?.enabled ?? before;
  return {
    // Separate from launching, so the site can be found while joining is by invitation.
    NEXT_PUBLIC_SEARCH_ENGINES: flag("site.search_engines", true) ? "on" : "off",
    NEXT_PUBLIC_PUFFIN_CARD: !flag("module.puffin_card", true) ? "off" : flag("module.puffin_coming_soon", false) ? "soon" : "on",
    NEXT_PUBLIC_CHARITY: flag("module.charity", false) ? "on" : "off",
    NEXT_PUBLIC_ISLANDER: flag("module.islander", false) ? "on" : "off",
    NEXT_PUBLIC_FREEBAY: flag("module.freebay", true) ? "on" : "off",
    NEXT_PUBLIC_FOR_SALE: flag("module.for_sale", true) ? "on" : "off",
    // One line, as $GITHUB_ENV needs: JSON writes any line break in a name as \n.
    NEXT_PUBLIC_MENU: JSON.stringify(menu ?? {}),
  };
}

async function read(path) {
  const { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: key } = process.env;
  for (let attempt = 1; ; attempt += 1) {
    try {
      const res = await fetch(`${url.replace(/\/+$/, "")}/rest/v1/${path}`, { headers: { apikey: key }, signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      if (attempt === 4) throw new Error(`Couldn't read ${path.split("?")[0]}: ${err.message}`);
      await new Promise((r) => setTimeout(r, attempt * 5000));
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const flags = await read("feature_flags?select=key,enabled&key=in.(site.search_engines,module.puffin_card,module.puffin_coming_soon,module.charity,module.freebay,module.for_sale,module.islander)");
    // No row yet on the deploy that introduces it.
    const [menu] = await read("site_settings?select=value&key=eq.menu.main");
    for (const [k, v] of Object.entries(buildSettings(flags, menu?.value))) {
      console.log(`${k}=${v}`);
      console.error(`${k}=${v}`);
    }
  } catch (err) {
    console.error(`::error::${err.message}. Nothing was deployed; the site stays as it was.`);
    process.exit(1);
  }
}
