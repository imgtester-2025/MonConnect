import type { CommunityBrief } from "@/lib/events";

export type PlaceKind = "eat_drink" | "visit" | "sport";
export const eatTypes = ["restaurant", "cafe", "pub", "takeaway", "bar", "ice_cream"] as const;
export const visitTypes = [
  "beach", "castle", "historic_site", "museum", "gallery", "nature_reserve", "country_park", "viewpoint", "attraction", "park", "garden", "zoo", "play_centre", "playground",
] as const;
export const sportTypes = [
  "leisure_centre", "bowls", "golf", "football", "rugby", "cricket", "watersports", "fitness", "climbing", "riding", "motorsport",
  "skate_park", "sports_club", "cinema_arts", "hall",
] as const;
export type PlaceType = (typeof eatTypes)[number] | (typeof visitTypes)[number] | (typeof sportTypes)[number];
export const eatFilters = ["vegetarian", "vegan", "dogs", "wheelchair", "outdoor_seating"] as const;
export const visitFilters = ["children", "free_entry", "dogs", "wheelchair"] as const;
export const sportFilters = ["juniors", "swimming_pool", "gym", "sports_hall", "wheelchair"] as const;
export type PlaceFilter = (typeof eatFilters)[number] | (typeof visitFilters)[number] | (typeof sportFilters)[number];
/** Each section's page. */
export const placePages = { eat_drink: "eat-drink", visit: "places", sport: "sport-leisure" } as const satisfies Record<PlaceKind, string>;
export type HygieneRating = "0" | "1" | "2" | "3" | "4" | "5" | "Exempt" | "AwaitingInspection" | "AwaitingPublication";

export interface PlaceCard {
  id: string;
  kind: PlaceKind;
  type: PlaceType;
  name: string;
  name_cy: string | null;
  summary_en: string | null;
  summary_cy: string | null;
  address: string | null;
  postcode: string | null;
  community: CommunityBrief | null;
  cuisine: string[];
  facilities: Record<string, boolean>;
  hygiene_rating: HygieneRating | null;
  hygiene_rating_date: string | null;
  free: boolean | null;
  award_en: string | null;
  award_cy: string | null;
  designation: string | null;
  lat: number;
  lon: number;
  origin: "genuine" | "demo";
  /** Official references (Cadw, bathing water, Food Standards Agency, OpenStreetMap), used to find the place's photo. */
  refs?: string[];
}

export interface PlaceDetail extends PlaceCard {
  telephone: string | null;
  website: string | null;
  opening_hours: string | null;
  details: Record<string, unknown>;
  verified_at: string | null;
  checked_at: string;
  sources: ("fsa" | "datamap_wales" | "openstreetmap" | "mon_connect")[];
  business: { slug: string; name: string } | null;
  nearby: { id: string; name: string; name_cy: string | null; type: PlaceType; kind: PlaceKind; distance_m: number }[];
}

/** Marks a place on the map. */
export const placeSymbol: Record<PlaceType, string> = {
  restaurant: "🍽️", cafe: "☕", pub: "🍺", takeaway: "🥡", bar: "🍸", ice_cream: "🍦",
  beach: "🏖️", castle: "🏰", historic_site: "🏛️", museum: "🏺", gallery: "🎨", nature_reserve: "🌿", country_park: "🌳",
  viewpoint: "🔭", attraction: "⭐", park: "🌳", garden: "🌷", zoo: "🦊", play_centre: "🎈", playground: "🛝",
  leisure_centre: "🏊", bowls: "🎳", golf: "⛳", football: "⚽", rugby: "🏉", cricket: "🏏", watersports: "⛵", fitness: "🏋️",
  climbing: "🧗", riding: "🐎", motorsport: "🏁", skate_park: "🛹", cinema_arts: "🎭", hall: "🏠", sports_club: "🏅",
};

export const placeName = (p: { name: string; name_cy: string | null }, locale: string) => (locale === "cy" && p.name_cy ? p.name_cy : p.name);

/**
 * Where to send directions when the position is only a postcode's: hygiene ratings and our own list place a
 * venue by postcode, while the other sources (whose references hold a "/") mark the spot itself.
 */
export function placeAddress(p: Pick<PlaceCard, "name" | "address" | "postcode" | "refs">): string | null {
  if (!p.address || !p.postcode || p.refs?.some((r) => r.includes("/"))) return null;
  return [p.name, p.address, p.postcode].join(", ");
}

/** "fish_and_chips" → "Fish and chips". */
export const cuisineLabel = (c: string) => (c.charAt(0).toUpperCase() + c.slice(1)).replace(/_/g, " ");

export function distanceLabel(m: number, t: { metres: string; km: string }): string {
  return m < 1000 ? t.metres.replace("{distance}", String(Math.round(m / 10) * 10)) : t.km.replace("{distance}", (m / 1000).toFixed(1));
}

export function directionsLink(lat: number, lon: number): string {
  return `https://www.openstreetmap.org/directions?to=${lat.toFixed(5)}%2C${lon.toFixed(5)}#map=16/${lat.toFixed(5)}/${lon.toFixed(5)}`;
}

/** Colour for a hygiene rating badge: the official scheme's numbers, never a star score. */
export function hygieneTone(r: HygieneRating | null): string {
  if (r === "5" || r === "4") return "bg-teal-100 text-teal-800";
  if (r === "3") return "bg-amber-100 text-amber-900";
  if (r === "0" || r === "1" || r === "2") return "bg-alert-100 text-alert-700";
  return "bg-slate-100 text-slate-700";
}
