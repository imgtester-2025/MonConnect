// Pure helpers for the "Book a table" checks: reads a business's own website and works out
// whether it takes online table bookings, and whether the site really is that business.
// Only the business's own site is read. Booking services (ResDiary, SevenRooms and so on)
// are recognised by their address and never fetched.
// Shared with unit tests.

export interface BookingPlace {
  id: string;
  name: string;
  postcode: string | null;
  website: string;
  booking_url: string | null;
  /** How the website was matched to the place before: by postcode, or by a person. */
  matched: "postcode" | "hand" | null;
}
export type BookingOutcome = "found" | "none" | "unsure" | "changed" | "unreachable" | "blocked";
export interface BookingResult {
  website: string;
  result: BookingOutcome;
  url?: string;
  matched?: "postcode";
  candidates: string[];
}
export type Page = { status: "ok"; url: string; html: string } | { status: "unreachable" | "blocked" };
export type GetPage = (url: string) => Promise<Page>;

/** Our name in robots.txt files. */
export const botName = "monconnect";

/** Services that take restaurant table bookings, with the paths that open one venue's booking page. */
const providers: { host: RegExp; path: RegExp }[] = [
  { host: /^booking\.resdiary\.com$/, path: /^\/widget\/\w+\/[^/]+/i },
  { host: /^(www\.)?resdiary\.com$/, path: /^\/restaurant\/[^/]+/i },
  { host: /(^|\.)dishcult\.com$/, path: /^\/restaurant\/[^/]+/i },
  { host: /(^|\.)sevenrooms\.com$/, path: /^\/(explore|reservations)\/[^/]+/i },
  { host: /(^|\.)opentable\.(com|co\.uk)$/, path: /^\/(r|restaurant\/profile|restref|booking)\/[^/]+/i },
  { host: /^web\.dojo\.app$/, path: /^\/create_booking\/vendor\/[^/]+/i },
  { host: /(^|\.)liveres\.co\.uk$/, path: /widget/i },
  { host: /^app\.tableo\.com$/, path: /^\/r\/[^/]+/i },
  { host: /(^|\.)designmynight\.com$/, path: /book/i },
  { host: /(^|\.)quandoo\.(com|co\.uk)$/, path: /\/(place|widget)\b/i },
  { host: /(^|\.)thefork\.(com|co\.uk)$/, path: /restaurant|widget/i },
  { host: /(^|\.)favouritetable\.com$/, path: /^\/[^/]+/ },
  { host: /(^|\.)eveve\.com$/, path: /^\/[^/]+/ },
  { host: /(^|\.)resy\.com$/, path: /^\/cities\/[^/]+/ },
  { host: /(^|\.)exploretock\.com$/, path: /^\/[^/]+/ },
  { host: /^togo\.uk\.com$/, path: /^\/makebooking.*venueid=\d+/i },
  { host: /^masterdiary\.co\.uk$/, path: /^\/book\b/i },
  { host: /^tables\.toasttab\.com$/, path: /^\/[^/]+/ },
];
/** A booking service loaded as a script or frame, even without a link to one venue. */
const providerHint = /resdiary\.com|sevenrooms\.com|opentable\.(com|co\.uk)|dojo\.app|liveres\.co\.uk|tableo\.com|designmynight\.com|quandoo\.|favouritetable\.com|eveve\.com|tables\.toasttab\.com/i;
const notTables = /voucher|gift|script|\.js$|\.css$|\/(static|assets)\//i;

const tableWords = /\b(book|reserve|booking|reserving)\b[^.!?]{0,20}\btables?\b|\btable (bookings?|reservations?)\b|\b(archebu|bwcio|cadw)\b[^.!?]{0,15}\b(bwrdd|fwrdd|byrddau)\b/i;
const bookingWords = /\b(book|bookings?|reserve|reservations?|archebu|bwcio)\b/i;
const roomWords = /\b(room|rooms|stay|hotel|availability|accommodation|cottage|pitch|voucher|event|ystafell)\b/i;
const contactWords = /\b(contact|find us|location|visit us|about|cysylltu)\b/i;

const decode = (s: string) => s.replace(/\\\//g, "/").replace(/&amp;|&#0*38;/gi, "&").replace(/&#0*39;|&rsquo;/gi, "'").replace(/&nbsp;/gi, " ");
const compact = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, "");

export function visibleText(html: string): string {
  return decode(html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(style|noscript)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<script\b(?![^>]*ld\+json)[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

function toUrl(href: string, base: string): URL | null {
  try {
    const u = new URL(decode(href).trim(), base);
    return u.protocol === "https:" || u.protocol === "http:" ? u : null;
  } catch {
    return null;
  }
}
const site = (u: URL) => u.hostname.replace(/^www\./, "").toLowerCase();
const sameSite = (a: URL, b: string) => site(a) === site(new URL(b));
/** The same page, whatever the www, trailing slash, letter case of the path or fragment. */
export const pageKey = (url: string) => {
  const u = new URL(url);
  return `${site(u)}${u.pathname.replace(/\/+$/, "").toLowerCase()}${u.search}`;
};

export function isProviderUrl(url: string): boolean {
  const u = toUrl(url, "https://invalid.example");
  if (!u || notTables.test(u.hostname + u.pathname)) return false;
  return providers.some((p) => p.host.test(u.hostname.toLowerCase()) && p.path.test(u.pathname + u.search));
}
/** One venue on one service: tracking parameters don't make it a different link. */
const providerKey = (url: string) => {
  const u = new URL(url);
  const id = u.searchParams.get("siteId") ?? u.searchParams.get("estateId") ?? u.searchParams.get("rid") ?? u.searchParams.get("venueid") ?? "";
  return `${site(u)}${u.pathname.replace(/\/+$/, "").toLowerCase()}?${id}`;
};

export function links(html: string, base: string): { url: string; text: string }[] {
  const out: { url: string; text: string }[] = [];
  for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = m[1].match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const label = m[1].match(/\baria-label\s*=\s*"([^"]*)"/i)?.[1] ?? "";
    const u = href && toUrl(href[1] ?? href[2] ?? href[3] ?? "", base);
    if (u) out.push({ url: u.toString(), text: visibleText(`${m[2]} ${label}`) });
  }
  return out;
}

export function providerUrls(html: string): string[] {
  const found = new Map<string, string>();
  for (const m of decode(html).matchAll(/https?:\/\/[^\s"'<>\\)]+/gi)) {
    const url = m[0].replace(/^http:/i, "https:");
    if (isProviderUrl(url) && !found.has(providerKey(url))) found.set(providerKey(url), url);
  }
  return [...found.values()];
}

/** The page itself takes a booking: a booking service on it, or a form asking when and for how many. */
export function takesBookings(html: string): boolean {
  if (providerUrls(html).length > 0) return true;
  const embeds = [...html.matchAll(/<(?:script|iframe)\b[^>]*\bsrc\s*=\s*["']?([^"'\s>]+)/gi)].map((m) => decode(m[1]));
  if (embeds.some((s) => providerHint.test(s) && !/voucher|gift/i.test(s))) return true;
  return [...html.matchAll(/<form\b[\s\S]*?<\/form>/gi)].some(([form]) =>
    /type\s*=\s*["']?(date|time)\b|name\s*=\s*["'][^"']*(date|time)/i.test(form)
    && /guests|covers|party|people|persons|diners/i.test(form) && !roomWords.test(visibleText(form)));
}

const generic = new Set(["the", "and", "of", "at", "on", "in", "y", "yr", "ltd", "limited", "hotel", "restaurant", "inn", "cafe", "caffi", "bar",
  "pub", "house", "tafarn", "gwesty", "kitchen", "bistro", "brasserie", "grill", "takeaway", "anglesey"]);
export function nameOnSite(name: string, text: string): boolean {
  const words = name.toLowerCase().replace(/['’]/g, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const telling = words.filter((w) => !generic.has(w) && w.length > 1);
  const body = compact(text);
  if (telling.length === 0) return body.includes(compact(name));
  return telling.filter((w) => body.includes(compact(w))).length >= Math.ceil(telling.length / 2);
}
export function postcodeOnSite(postcode: string | null, text: string): boolean {
  if (!postcode) return false;
  const [out, inn] = postcode.split(" ");
  return new RegExp(`\\b${out}[\\s\\u00a0]*${inn}\\b`, "i").test(text);
}

// ---------------------------------------------------------------------------
// robots.txt
// ---------------------------------------------------------------------------
/** Whether a robots.txt lets us read a path. The longest matching rule wins; Allow wins a tie. */
export function robotsAllow(robots: string, path: string): boolean {
  const groups: { agents: string[]; rules: { allow: boolean; path: string }[] }[] = [];
  let current: (typeof groups)[number] | null = null;
  let namingAgents = false;
  for (const line of robots.split(/\r?\n/)) {
    const m = line.replace(/#.*/, "").match(/^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i);
    if (!m) continue;
    const key = m[1].toLowerCase();
    if (key === "user-agent") {
      if (!current || !namingAgents) groups.push((current = { agents: [], rules: [] }));
      current.agents.push(m[2].toLowerCase());
      namingAgents = true;
    } else if (key === "allow" || key === "disallow") {
      namingAgents = false;
      if (current && m[2]) current.rules.push({ allow: key === "allow", path: m[2] });
    }
  }
  const named = groups.filter((g) => g.agents.some((a) => a !== "*" && a !== "" && botName.startsWith(a)));
  const rules = (named.length ? named : groups.filter((g) => g.agents.includes("*"))).flatMap((g) => g.rules);
  let best: { allow: boolean; length: number } | null = null;
  for (const r of rules) {
    const pattern = r.path.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$");
    if (!new RegExp(`^${pattern}`).test(path)) continue;
    if (!best || r.path.length > best.length || (r.path.length === best.length && r.allow)) best = { allow: r.allow, length: r.path.length };
  }
  return best?.allow ?? true;
}

/** Only ordinary public web addresses: never this machine, a private network or an odd port. */
export function isPublicAddress(url: string): boolean {
  const u = toUrl(url, "invalid:");
  if (!u || u.port || u.username || u.password) return false;
  const host = u.hostname.toLowerCase();
  return host.includes(".") && !/^[\d.]+$/.test(host) && !host.includes(":") && !/\.(local|internal|localhost|home|lan)$/.test(host);
}

// ---------------------------------------------------------------------------
// One place
// ---------------------------------------------------------------------------
export async function checkPlace(place: BookingPlace, get: GetPage): Promise<BookingResult> {
  const base = { website: place.website, candidates: [] as string[] };
  const home = await get(place.website);
  if (home.status !== "ok") return { ...base, result: home.status };

  const read = new Map<string, { url: string; html: string }>([[pageKey(home.url), home]]);
  const open = async (url: string) => {
    const key = pageKey(url);
    if (!read.has(key)) {
      const page = await get(url);
      // A page that sends us to another site is not this business's page.
      if (page.status !== "ok" || !sameSite(new URL(page.url), home.url)) return null;
      read.set(key, page);
    }
    return read.get(key)!;
  };

  const own = links(home.html, home.url).filter((l) => sameSite(new URL(l.url), home.url));
  const byKey = (list: typeof own) => [...new Map(list.map((l) => [pageKey(l.url), l])).values()];
  const tablePages = byKey(own.filter((l) => tableWords.test(l.text) || tableWords.test(new URL(l.url).pathname.replace(/[-_/]+/g, " "))));
  const bookingPages = byKey(own.filter((l) => bookingWords.test(l.text) && !roomWords.test(l.text)));
  const toRead = byKey([...tablePages, ...bookingPages]).filter((l) => pageKey(l.url) !== pageKey(home.url)).slice(0, 4);
  const taking: { url: string; html: string }[] = [];
  for (const l of toRead) {
    const page = await open(l.url);
    if (page && takesBookings(page.html)) taking.push({ url: l.url, html: page.html });
  }
  // Some small sites have one page, with the booking form on it.
  if (taking.length === 0 && providerUrls(home.html).length === 0 && takesBookings(home.html)) taking.push(home);

  const allText = () => [...read.values()].map((p) => visibleText(p.html)).join(" ");
  if (!postcodeOnSite(place.postcode, allText())) {
    for (const l of byKey(own.filter((x) => contactWords.test(x.text))).slice(0, 2)) await open(l.url);
  }
  const text = allText();
  const byPostcode = postcodeOnSite(place.postcode, text) && nameOnSite(place.name, text);
  const matched = byPostcode ? ({ matched: "postcode" } as const) : {};
  // The postcode used to be here: the address may have been sold on or the site taken over.
  if (!byPostcode && (place.matched === "postcode" || (place.matched === "hand" && !nameOnSite(place.name, text)))) return { ...base, result: "changed" };
  const isThisPlace = byPostcode || place.matched === "hand";

  const venues = [...new Map([...read.values()].flatMap((p) => providerUrls(p.html)).map((u) => [providerKey(u), u])).values()];

  // The link already shown stays as long as the site still points to it.
  if (place.booking_url && isThisPlace) {
    const known = place.booking_url;
    const still = isProviderUrl(known)
      ? venues.some((v) => providerKey(v) === providerKey(known))
      : [...read.values()].some((p) => links(p.html, p.url).some((l) => pageKey(l.url) === pageKey(known))) && (await open(known)) !== null;
    if (still) return { ...base, ...matched, result: "found", url: known };
  }

  // Prefer the business's own booking page; otherwise the one booking service it links to.
  const https = (u: string) => u.replace(/^http:/i, "https:");
  const pages = byKey(taking.map((p) => ({ url: https(p.url), text: "" }))).map((p) => p.url);
  const tableOnly = pages.filter((p) => tablePages.some((l) => pageKey(l.url) === pageKey(p)));
  const choice = tableOnly.length === 1 ? tableOnly[0] : pages.length === 1 ? pages[0] : pages.length === 0 && venues.length === 1 ? venues[0] : null;
  const candidates = [...new Set([...pages, ...venues])].slice(0, 6);
  if (candidates.length === 0) return { ...base, ...matched, result: "none" };
  if (choice && isThisPlace && venues.length <= 1) return { ...base, ...matched, result: "found", url: choice, candidates: [] };
  return { ...base, ...matched, result: "unsure", candidates: choice ? [choice, ...candidates.filter((c) => c !== choice)] : candidates };
}
