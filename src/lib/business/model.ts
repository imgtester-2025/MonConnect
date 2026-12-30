import { withBase } from "@/lib/routes";
import { socialNetworks } from "@/lib/social";
import { z } from "zod";

/** Business directory and advertising values. They mirror the Phase 5 migration. */
export const directoryStatuses = ["draft", "pending", "published", "suspended"] as const;
export type DirectoryStatus = (typeof directoryStatuses)[number];

export const campaignStatuses = ["draft", "pending_review", "approved", "rejected", "paused", "ended"] as const;
export type CampaignStatus = (typeof campaignStatuses)[number];

export const claimStatuses = ["pending", "approved", "rejected", "withdrawn"] as const;
export type ClaimStatus = (typeof claimStatuses)[number];

export const subscriptionStatuses = ["trialing", "active", "past_due", "cancelled", "incomplete", "complimentary"] as const;
export type SubscriptionStatus = (typeof subscriptionStatuses)[number];

export const features = [
  "listing", "logo", "cover", "enhanced_description", "social_links", "full_page", "gallery",
  "services", "prices", "tailored_page", "enquiries", "offers", "banner_placements", "homepage_exposure", "campaign_analytics",
] as const;
export type Feature = (typeof features)[number];

/** A feature's limit, or null when the business isn't entitled to it. Unlimited is a large number. */
export type Entitlements = Partial<Record<Feature, number>>;

export const UNLIMITED = 2147483647;

export function entitlementsFromRows(rows: { feature: string; limit_value: number | null }[] | null | undefined): Entitlements {
  const out: Entitlements = {};
  for (const r of rows ?? []) {
    if ((features as readonly string[]).includes(r.feature)) out[r.feature as Feature] = r.limit_value ?? UNLIMITED;
  }
  return out;
}

export function has(ent: Entitlements, feature: Feature): boolean {
  return ent[feature] !== undefined;
}


const httpsUrl = z
  .string()
  .trim()
  .max(500)
  .regex(/^https:\/\/[^\s@/]+\.[^\s@]+$/, "https");

const optionalText = (max: number) =>
  z.string().trim().max(max).transform((v) => (v === "" ? null : v));

/** What a member can edit on their business. The database checks plan entitlements again. */
export const businessInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  category_id: z.string().uuid(),
  locality_id: z.string().uuid(),
  summary: z.string().trim().min(10).max(300),
  description: optionalText(3000),
  address_text: optionalText(300),
  telephone: z.string().trim().max(40).regex(/^[0-9 +()-]*$/, "phone").transform((v) => (v === "" ? null : v)),
  email: z.union([z.literal(""), z.string().trim().email().max(200)]).transform((v) => (v === "" ? null : v)),
  website: z.union([z.literal(""), httpsUrl]).transform((v) => (v === "" ? null : v)),
  is_mainland: z.boolean(),
  serves_whole_island: z.boolean(),
  service_locality_ids: z.array(z.string().uuid()).max(60),
  social_links: z.record(z.enum(socialNetworks), z.union([z.literal(""), httpsUrl])).transform((links) =>
    Object.fromEntries(Object.entries(links).filter(([, v]) => v !== "")),
  ),
});
export type BusinessInput = z.input<typeof businessInputSchema>;

export const claimSchema = z.object({
  evidence: z.string().trim().min(10).max(2000),
  phone: z.string().trim().max(40),
});

export const enquirySchema = z.string().trim().min(10).max(2000);

/** What `business_removal` says: any reasons to refuse, as `app.business_removal_blocks` names them, and the pictures to remove first. */
export interface BusinessRemoval {
  blocks: ("unclaimed" | "subscription" | "open_reports" | "suspended")[];
  files: { bucket: string; name: string }[];
}

/** What an owner can do with a business in a given state. The database re-checks each one. */
export function businessActions(status: DirectoryStatus): ("submit" | "withdraw" | "view")[] {
  switch (status) {
    case "draft":
      return ["submit"];
    case "pending":
      return ["withdraw"];
    case "published":
      return ["view"];
    default:
      return [];
  }
}

export function campaignActions(status: CampaignStatus): ("edit" | "submit" | "delete")[] {
  if (status === "draft") return ["edit", "submit", "delete"];
  if (status === "rejected") return ["edit", "submit", "delete"];
  return [];
}

/** Admin actions for a campaign, matching admin_campaign_action. */
export function adminCampaignActions(status: CampaignStatus): ("approve" | "reject" | "pause" | "end")[] {
  switch (status) {
    case "pending_review":
      return ["approve", "reject", "end"];
    case "approved":
      return ["pause", "end"];
    case "paused":
      return ["approve", "end"];
    default:
      return [];
  }
}

export interface PlacementSize {
  width: number;
  height: number;
  mobile_width: number | null;
  mobile_height: number | null;
}

/** Advert images must match the placement's desktop or mobile size exactly. */
export function creativeFits(placement: PlacementSize, width: number, height: number): boolean {
  return (
    (width === placement.width && height === placement.height) ||
    (placement.mobile_width !== null && width === placement.mobile_width && height === placement.mobile_height)
  );
}

export const maxCreativeBytes = 1024 * 1024;

export function creativeProblem(file: { type: string; size: number }): "type" | "size" | null {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return "type";
  if (file.size > maxCreativeBytes) return "size";
  return null;
}

/** Demo creatives live in the site's public folder, marked with a demo: prefix in the database. */
export function creativeSrc(path: string, storageUrl: (p: string) => string): string {
  return path.startsWith("demo:/images/demo-ads/") ? withBase(path.slice("demo:".length)) : storageUrl(path);
}

/** Directory filters, kept in the URL so searches can be shared. */
export interface DirectoryFilters {
  q: string;
  category: string;
  locality: string;
  base: "" | "island" | "mainland";
  page: number;
}

export function directoryFiltersFromParams(params: URLSearchParams): DirectoryFilters {
  const base = params.get("base");
  const page = Number.parseInt(params.get("page") ?? "1", 10);
  return {
    q: (params.get("q") ?? "").slice(0, 100),
    category: (params.get("category") ?? "").replace(/[^a-z0-9-]/g, "").slice(0, 60),
    locality: (params.get("locality") ?? "").replace(/[^a-z0-9-]/g, "").slice(0, 60),
    base: base === "island" || base === "mainland" ? base : "",
    page: Number.isFinite(page) && page > 0 ? Math.min(page, 500) : 1,
  };
}

export function directoryFiltersToParams(f: DirectoryFilters): URLSearchParams {
  const p = new URLSearchParams();
  if (f.q.trim()) p.set("q", f.q.trim());
  if (f.category) p.set("category", f.category);
  if (f.locality) p.set("locality", f.locality);
  if (f.base) p.set("base", f.base);
  if (f.page > 1) p.set("page", String(f.page));
  return p;
}

/** Makes free text safe to place inside a PostgREST or() filter. */
export function ilikeTerm(q: string): string {
  return q.replace(/[,()*%\\:."']/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

export function formatPence(pence: number, locale: string): string {
  return new Intl.NumberFormat(locale === "cy" ? ["cy-GB", "en-GB"] : "en-GB", {
    style: "currency",
    currency: "GBP",
    minimumFractionDigits: pence % 100 === 0 ? 0 : 2,
  }).format(pence / 100);
}

export interface PlanPriceRow {
  id: string;
  billing_interval: "month" | "year";
  amount_pence: number | null;
  active: boolean;
}

/** The price on offer for an interval, or null when the plan isn't sold that way. */
export function planPrice<T extends PlanPriceRow>(prices: T[], interval: "month" | "year"): (T & { amount_pence: number }) | null {
  const row = prices.find((x) => x.active && x.billing_interval === interval);
  return row?.amount_pence ? (row as T & { amount_pence: number }) : null;
}

/** What paying yearly saves over twelve monthly payments; 0 when it saves nothing. */
export function yearlySaving(month: number | null | undefined, year: number | null | undefined): number {
  return month && year ? Math.max(0, month * 12 - year) : 0;
}

/**
 * Whether a plan is on now. A free plan keeps the status "complimentary" until the daily job closes it,
 * but it stops counting at its end date, as in app.org_active_plans.
 */
export function isPlanLive(s: { status: string; source: string; current_period_end: string | null }, now = Date.now()): boolean {
  if (!["active", "trialing", "past_due", "complimentary"].includes(s.status)) return false;
  return s.source !== "manual" || !s.current_period_end || Date.parse(s.current_period_end) > now;
}

/** "19.99" → 1999, "" → null, anything outside £1 to £1,000 → undefined. */
export function penceFromInput(value: string): number | null | undefined {
  const v = value.trim().replace(/^£/, "");
  if (v === "") return null;
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(v)) return undefined;
  const pence = Math.round(Number(v) * 100);
  return pence >= 100 && pence <= 100000 ? pence : undefined;
}

let adVisitor: string | null = null;

/**
 * An anonymous token for counting advert impressions once per visit. It lasts until the page is
 * reloaded, is never stored on the device (so needs no consent) and is never linked to an account.
 */
export function visitorToken(random: () => string): string {
  adVisitor ??= random();
  return adVisitor;
}

/** Rough check for automated visitors, so their views are kept out of advert statistics. */
export function looksLikeBot(userAgent: string, webdriver: boolean): boolean {
  return webdriver || /bot|crawl|spider|slurp|headless|lighthouse|preview/i.test(userAgent);
}

/** Datetime-local value → ISO string, or null when blank or invalid. */
export function isoFromLocal(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function localFromIso(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Account, admin, card, legal and advertising pages carry no header or footer adverts. */
export function showsSiteAds(pathname: string): boolean {
  const section = pathname.split("/")[2] ?? "";
  return !["account", "admin", "pass", "offline", "register-interest", "privacy", "terms", "help", "feedback", "advertise", "founding-business", "transparency", "donate"].includes(section);
}
