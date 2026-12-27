/** The networks a business or the site itself can link to. */
export const socialNetworks = ["facebook", "instagram", "x", "linkedin", "tiktok", "youtube"] as const;
export type SocialNetwork = (typeof socialNetworks)[number];

export const socialLabels: Record<SocialNetwork, string> = {
  facebook: "Facebook", instagram: "Instagram", x: "X", linkedin: "LinkedIn", tiktok: "TikTok", youtube: "YouTube",
};

/** The site's own pages: the public `social.links` setting, edited in Admin → Settings. Empty means hidden. */
export type SocialLinks = Record<SocialNetwork, string>;

// The database checks the same addresses in app.check_social_links().
const domains: Record<SocialNetwork, string[]> = {
  facebook: ["facebook.com"], instagram: ["instagram.com"], x: ["x.com", "twitter.com"],
  linkedin: ["linkedin.com"], tiktok: ["tiktok.com"], youtube: ["youtube.com"],
};

/** Tidies a typed address, adding https:// if it was left off. Null if it isn't a page on that network. */
export function socialAddress(network: SocialNetwork, typed: string): string | null {
  const text = typed.trim();
  if (!text) return "";
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text.replace(/^http:/i, "https:") : `https://${text}`);
  } catch {
    return null;
  }
  const known = domains[network].some((d) => url.hostname === d || url.hostname.endsWith(`.${d}`));
  if (url.protocol !== "https:" || url.username || url.password || url.port || !known || url.pathname === "/" || url.href.length > 300) return null;
  return url.href;
}

/** Reads the stored setting, dropping anything that isn't a page on its own network. */
export function parseSocialLinks(value: unknown): SocialLinks {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return Object.fromEntries(socialNetworks.map((n) => {
    const stored = v[n];
    return [n, typeof stored === "string" ? socialAddress(n, stored) ?? "" : ""];
  })) as SocialLinks;
}
