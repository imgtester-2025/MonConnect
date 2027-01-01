import { z } from "zod";

/**
 * Public build-time configuration. Only NEXT_PUBLIC_ values are allowed here:
 * the site is exported as static files, so anything referenced is visible to
 * visitors. Secrets (service role key, Stripe secret, feed credentials) live only
 * in Supabase Edge Function secrets, never in this repository or the browser.
 */
const schema = z.object({
  // Whether search engines may list the site. Set by scripts/site-state.mjs; off unless a deploy says otherwise.
  NEXT_PUBLIC_SEARCH_ENGINES: z.enum(["on", "off"]).default("off"),
  // Set by scripts/site-state.mjs from the administrator's switches; the browser re-checks it on every visit.
  NEXT_PUBLIC_PUFFIN_CARD: z.enum(["on", "soon", "off"]).default("on"),
  // Also set by scripts/site-state.mjs: whether the charity pages and promise are shown.
  NEXT_PUBLIC_CHARITY: z.enum(["on", "off"]).default("on"),
  // And whether Freebay and For Sale are open.
  NEXT_PUBLIC_FREEBAY: z.enum(["on", "off"]).default("on"),
  NEXT_PUBLIC_FOR_SALE: z.enum(["on", "off"]).default("on"),
  // And whether The Islander magazine has its page. Off unless a deploy says otherwise.
  NEXT_PUBLIC_ISLANDER: z.enum(["on", "off"]).default("off"),
  // The main menu as set in Admin → Menu editor, as JSON. Left out, the menu is the original one.
  NEXT_PUBLIC_MENU: z.string().optional(),
  NEXT_PUBLIC_SITE_URL: z.string().url().default("http://localhost:3000"),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(20).optional(),
  // Cloudflare Turnstile site key (public by design). Its secret goes in Supabase, never here.
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().min(10).optional(),
});

export type PublicEnv = z.infer<typeof schema>;

export function parsePublicEnv(raw: Record<string, string | undefined>): PublicEnv {
  const cleaned = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, v === "" ? undefined : v]));
  return schema.parse(cleaned);
}

// Each variable is referenced explicitly so Next.js can inline it at build time.
export const publicEnv = parsePublicEnv({
  NEXT_PUBLIC_SEARCH_ENGINES: process.env.NEXT_PUBLIC_SEARCH_ENGINES,
  NEXT_PUBLIC_PUFFIN_CARD: process.env.NEXT_PUBLIC_PUFFIN_CARD,
  NEXT_PUBLIC_CHARITY: process.env.NEXT_PUBLIC_CHARITY,
  NEXT_PUBLIC_FREEBAY: process.env.NEXT_PUBLIC_FREEBAY,
  NEXT_PUBLIC_FOR_SALE: process.env.NEXT_PUBLIC_FOR_SALE,
  NEXT_PUBLIC_ISLANDER: process.env.NEXT_PUBLIC_ISLANDER,
  NEXT_PUBLIC_MENU: process.env.NEXT_PUBLIC_MENU,
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
});

export const puffinCardInBuild = publicEnv.NEXT_PUBLIC_PUFFIN_CARD;
export const charityInBuild = publicEnv.NEXT_PUBLIC_CHARITY === "on";
export const marketsInBuild = { freebay: publicEnv.NEXT_PUBLIC_FREEBAY === "on", for_sale: publicEnv.NEXT_PUBLIC_FOR_SALE === "on" };
export const islanderInBuild = publicEnv.NEXT_PUBLIC_ISLANDER === "on";
export const menuInBuild = publicEnv.NEXT_PUBLIC_MENU;
/** Whether this build lets search engines in. It has nothing to do with who can join (useSiteState). */
export const searchEnginesAllowed = publicEnv.NEXT_PUBLIC_SEARCH_ENGINES === "on";
/** Whether this build has the bot check (Cloudflare Turnstile). The feedback form is closed without it. */
export const botCheckInBuild = Boolean(publicEnv.NEXT_PUBLIC_TURNSTILE_SITE_KEY);
export const isSupabaseConfigured = Boolean(
  publicEnv.NEXT_PUBLIC_SUPABASE_URL && publicEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,
);
