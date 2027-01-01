import type { ListingKind } from "@/lib/marketplace/model";

/** Which of the two marketplaces the administrator has open. */
export type OpenMarkets = Record<ListingKind, boolean>;
/** Names the wording that fits (`market.site` in the dictionaries). */
export type MarketState = "both" | ListingKind | "none";

export function marketState(open: OpenMarkets): MarketState {
  return open.freebay ? (open.for_sale ? "both" : "freebay") : open.for_sale ? "for_sale" : "none";
}

/** False for a page that belongs to a closed marketplace, so links to it can be left out. */
export function pageOpen(slug: string, open: OpenMarkets): boolean {
  if (slug === "freebay") return open.freebay;
  if (slug === "for-sale") return open.for_sale;
  if (slug === "account/listings/edit") return open.freebay || open.for_sale;
  return true;
}

/** A product on a shop's page, from public.shop_products. */
export interface ShopProduct {
  id: string;
  name: string;
  price_text: string | null;
  image_path: string | null;
  origin: "genuine" | "demo";
  shop: { slug: string; name: string };
  locality: { name_en: string; name_cy: string } | null;
}

/** Shares `most` places between listings and products, turn about; either fills the places the other can't. */
export function shareOut<A, B>(listings: A[], products: B[], most: number): (A | B)[] {
  const half = Math.ceil(most / 2);
  const a = listings.slice(0, Math.max(half, most - products.length));
  const b = products.slice(0, most - a.length);
  return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => [...a.slice(i, i + 1), ...b.slice(i, i + 1)]).flat();
}
