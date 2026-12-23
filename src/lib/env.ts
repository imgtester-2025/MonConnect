import { z } from "zod";

/**
 * Public build-time configuration. Only NEXT_PUBLIC_ values are allowed here:
 * the site is exported as static files, so anything referenced is visible to
 * visitors. Secrets (service role key, Stripe secret, feed credentials) live only
 * in Supabase Edge Function secrets, never in this repository or the browser.
 */
const schema = z.object({
  NEXT_PUBLIC_APP_ENVIRONMENT: z.enum(["demo", "live"]).default("demo"),
  // Both set by scripts/site-state.mjs from the administrator's switches; the browser re-checks it on every visit.
  NEXT_PUBLIC_PUFFIN_CARD: z.enum(["on", "off"]).default("on"),
  NEXT_PUBLIC_RADIO: z.enum(["on", "off"]).default("off"),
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
  NEXT_PUBLIC_APP_ENVIRONMENT: process.env.NEXT_PUBLIC_APP_ENVIRONMENT,
  NEXT_PUBLIC_PUFFIN_CARD: process.env.NEXT_PUBLIC_PUFFIN_CARD,
  NEXT_PUBLIC_RADIO: process.env.NEXT_PUBLIC_RADIO,
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
});

export const isPuffinCardInBuild = publicEnv.NEXT_PUBLIC_PUFFIN_CARD === "on";
export const isRadioInBuild = publicEnv.NEXT_PUBLIC_RADIO === "on";
/** Whether this build keeps search engines out. Sign-up follows the database instead (useSiteState). */
export const isDemoEnvironment = publicEnv.NEXT_PUBLIC_APP_ENVIRONMENT === "demo";
export const isSupabaseConfigured = Boolean(
  publicEnv.NEXT_PUBLIC_SUPABASE_URL && publicEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,
);
