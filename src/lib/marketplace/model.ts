import { z } from "zod";

/** Marketplace domain values. They mirror the enums in the Phase 4 migration. */
export const listingKinds = ["freebay", "for_sale"] as const;
export type ListingKind = (typeof listingKinds)[number];

export const listingStatuses = [
  "draft", "awaiting_approval", "published", "reserved", "collected", "sold",
  "withdrawn", "expired", "rejected", "removed",
] as const;
export type ListingStatus = (typeof listingStatuses)[number];

export const conditions = ["new", "like_new", "good", "fair", "for_parts"] as const;
export type Condition = (typeof conditions)[number];

export const priceTypes = ["fixed", "offers"] as const;
export type PriceType = (typeof priceTypes)[number];

export const reportReasons = ["spam", "scam", "offensive", "prohibited_item", "misleading", "safety", "other"] as const;
export type ReportReason = (typeof reportReasons)[number];

export type ExchangeStatus = "pending" | "confirmed" | "disputed" | "cancelled";

export const kindSlug: Record<ListingKind, string> = { freebay: "freebay", for_sale: "for-sale" };

export function kindFromParam(value: string | null | undefined): ListingKind | null {
  if (value === "freebay") return "freebay";
  if (value === "for_sale" || value === "for-sale") return "for_sale";
  return null;
}

/** Statuses a listing is shown to the public in. */
export const liveStatuses: ListingStatus[] = ["published", "reserved"];

/** The database's answer when a listing needs an emailed code before it can be published. */
export const LISTING_CODE_NEEDED = "LC001";

export type ListingAction =
  | "edit" | "submit" | "reserve" | "unreserve" | "withdraw" | "renew" | "handOver" | "delete" | "view";

/** What the seller can do next with a listing, given its status. The database re-checks each one. */
export function availableActions(status: ListingStatus, expired = false): ListingAction[] {
  switch (status) {
    case "draft":
      return ["edit", "submit", "delete"];
    case "awaiting_approval":
      return ["edit", "withdraw"];
    case "published":
      return expired ? ["renew", "withdraw"] : ["view", "edit", "reserve", "handOver", "renew", "withdraw"];
    case "reserved":
      return expired ? ["renew", "withdraw"] : ["view", "edit", "unreserve", "handOver", "renew", "withdraw"];
    case "expired":
      return ["renew", "withdraw"];
    default:
      return [];
  }
}

export type ListingGroup = "live" | "pending" | "finished";
export function listingGroup(status: ListingStatus): ListingGroup {
  if (status === "published" || status === "reserved") return "live";
  if (status === "draft" || status === "awaiting_approval") return "pending";
  return "finished";
}

/** Whole pounds and pence from user input ("12", "12.5", "£12.50") to pence, or null if invalid. */
export function parsePounds(input: string): number | null {
  const clean = input.trim().replace(/^£/, "").replace(/,/g, "");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(clean)) return null;
  const pence = Math.round(Number(clean) * 100);
  return pence >= 1 && pence <= 100_000_000 ? pence : null;
}

export function penceToInput(pence: number | null | undefined): string {
  if (pence == null) return "";
  return pence % 100 === 0 ? String(pence / 100) : (pence / 100).toFixed(2);
}

export function formatPrice(pence: number, locale: string): string {
  return new Intl.NumberFormat(locale === "cy" ? ["cy-GB", "en-GB"] : "en-GB", {
    style: "currency",
    currency: "GBP",
    minimumFractionDigits: pence % 100 === 0 ? 0 : 2,
  }).format(pence / 100);
}

/** Listing form input. Limits match the table constraints. */
export const listingInputSchema = z
  .object({
    kind: z.enum(listingKinds),
    categoryId: z.string().uuid(),
    title: z.string().trim().min(3).max(100),
    description: z.string().trim().min(10).max(4000),
    condition: z.enum(conditions),
    pricePence: z.number().int().min(1).max(100_000_000).nullable(),
    priceType: z.enum(priceTypes).nullable(),
    localityId: z.string().uuid(),
    collectionAvailable: z.boolean(),
    deliveryAvailable: z.boolean(),
    businessSeller: z.boolean(),
  })
  .refine((v) => v.collectionAvailable || v.deliveryAvailable, { path: ["collectionAvailable"], message: "collection_or_delivery" })
  .refine((v) => v.kind === "for_sale" || !v.businessSeller, { path: ["businessSeller"], message: "for_sale_only" })
  .refine((v) => (v.kind === "freebay" ? v.pricePence === null && v.priceType === null : v.pricePence !== null && v.priceType !== null), {
    path: ["pricePence"],
    message: "price",
  });
export type ListingInput = z.infer<typeof listingInputSchema>;

export const allowedImageTypes = ["image/jpeg", "image/png", "image/webp"] as const;
export const maxImageBytes = 5 * 1024 * 1024;

export function imageProblem(file: { type: string; size: number }): "type" | "size" | null {
  if (!(allowedImageTypes as readonly string[]).includes(file.type)) return "type";
  if (file.size > maxImageBytes) return "size";
  return null;
}

export function imageExtension(type: string): string {
  return type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg";
}

/** Browse filters, kept in the URL so searches can be shared and saved. */
export interface BrowseFilters {
  q: string;
  category: string;
  locality: string;
  condition: string;
  min: string;
  max: string;
  sort: "newest" | "price_asc" | "price_desc";
  page: number;
}

const sorts = ["newest", "price_asc", "price_desc"] as const;

export function filtersFromParams(params: URLSearchParams): BrowseFilters {
  const sort = params.get("sort");
  const page = Number.parseInt(params.get("page") ?? "1", 10);
  return {
    q: (params.get("q") ?? "").slice(0, 100),
    category: params.get("category") ?? "",
    locality: params.get("locality") ?? "",
    condition: (conditions as readonly string[]).includes(params.get("condition") ?? "") ? params.get("condition")! : "",
    min: /^\d{1,7}$/.test(params.get("min") ?? "") ? params.get("min")! : "",
    max: /^\d{1,7}$/.test(params.get("max") ?? "") ? params.get("max")! : "",
    sort: (sorts as readonly string[]).includes(sort ?? "") ? (sort as BrowseFilters["sort"]) : "newest",
    page: Number.isFinite(page) && page > 0 && page < 1000 ? page : 1,
  };
}

export function filtersToParams(filters: Partial<BrowseFilters>): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || value === "" || (key === "sort" && value === "newest") || (key === "page" && value === 1)) continue;
    params.set(key, String(value));
  }
  return params;
}

/** Removes the page number, so a saved search always starts at the first page. */
export function savedQuery(filters: BrowseFilters): Record<string, string> {
  return Object.fromEntries(filtersToParams({ ...filters, page: 1 }).entries());
}
