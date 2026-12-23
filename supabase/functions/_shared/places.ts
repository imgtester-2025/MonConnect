// Pure helpers for Eat & Drink, Places to Visit and Sport & Leisure: open data → place rows.
// Sources:
//   * Food Standards Agency ratings API (Open Government Licence): food businesses and
//     their official hygiene rating.
//   * DataMapWales (Open Government Licence): Cadw guardianship sites, designated bathing
//     waters, coastal awards, national and local nature reserves, country parks.
//   * OpenStreetMap via Overpass (© OpenStreetMap contributors, ODbL): cafés, pubs,
//     restaurants, attractions, museums, beaches, viewpoints, with websites, opening hours
//     and facilities.
//   * Short lists checked by hand: sports venues and clubs (sport.ts), play centres and family
//     attractions (children.ts).
// Shared with unit tests.
import { playgroundNames, playgroundsWanted } from "./children.ts";
import { mergeSport, sportNames, sportQuery, sportType, sportWanted } from "./sport.ts";

export type PlaceKind = "eat_drink" | "visit" | "sport";
export type PlaceType =
  | "restaurant" | "cafe" | "pub" | "takeaway" | "bar" | "ice_cream"
  | "beach" | "castle" | "historic_site" | "museum" | "gallery" | "nature_reserve" | "country_park" | "viewpoint"
  | "attraction" | "park" | "garden" | "zoo" | "play_centre" | "playground"
  | "leisure_centre" | "fitness" | "golf" | "bowls" | "football" | "rugby" | "cricket" | "watersports" | "riding"
  | "climbing" | "motorsport" | "skate_park" | "cinema_arts" | "hall" | "sports_club";
export type PlaceSource = "fsa" | "datamap_wales" | "openstreetmap" | "mon_connect";

export interface PlaceRow {
  source_ref: string;
  kind: PlaceKind;
  type: PlaceType;
  name: string;
  name_cy?: string | null;
  address?: string | null;
  postcode?: string | null;
  telephone?: string | null;
  website?: string | null;
  lat: number;
  lon: number;
  area?: { type: "Polygon" | "MultiPolygon"; coordinates: unknown } | null;
  cuisine?: string[];
  facilities?: Record<string, boolean>;
  opening_hours?: string | null;
  hygiene_rating?: string | null;
  hygiene_rating_date?: string | null;
  details?: Record<string, unknown>;
  source_url?: string | null;
}

export const eatTypes: PlaceType[] = ["restaurant", "cafe", "pub", "takeaway", "bar", "ice_cream"];
export const sportTypes: PlaceType[] = [
  "leisure_centre", "fitness", "golf", "bowls", "football", "rugby", "cricket", "watersports", "riding",
  "climbing", "motorsport", "skate_park", "cinema_arts", "hall", "sports_club",
];
export const kindOf = (t: PlaceType): PlaceKind => (eatTypes.includes(t) ? "eat_drink" : sportTypes.includes(t) ? "sport" : "visit");

const clean = (v: unknown, max: number): string | null => {
  const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  return s ? s.slice(0, max) : null;
};

/** "THE BULL INN" or "CORS GOCH" → "The Bull Inn" / "Cors Goch"; mixed-case names are kept. */
export function tidyName(v: string): string {
  const s = v.replace(/\s+/g, " ").trim();
  if (s !== s.toUpperCase() || !/[A-Z]/.test(s)) return s;
  const small = new Set(["and", "of", "the", "y", "yr", "a", "ar", "on", "in"]);
  return s.toLowerCase().split(" ").map((w, i) => (i > 0 && small.has(w) ? w : w.replace(/(^|[-'(/])(\p{L})/gu, (_m, p, c) => p + c.toUpperCase()))).join(" ");
}

export function cleanPostcode(v: unknown): string | null {
  const s = typeof v === "string" ? v.toUpperCase().replace(/\s+/g, "") : "";
  return /^[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2}$/.test(s) ? `${s.slice(0, -3)} ${s.slice(-3)}` : null;
}

export function cleanWebsite(v: unknown): string | null {
  const s = clean(v, 300);
  if (!s) return null;
  const url = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  try {
    const u = new URL(url);
    return u.hostname.includes(".") ? u.toString() : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Food Standards Agency
// ---------------------------------------------------------------------------
export interface FsaEstablishment {
  FHRSID: number;
  BusinessName?: string;
  BusinessType?: string;
  AddressLine1?: string;
  AddressLine2?: string;
  AddressLine3?: string;
  AddressLine4?: string;
  PostCode?: string;
  RatingValue?: string;
  RatingDate?: string | null;
  geocode?: { longitude?: string | number | null; latitude?: string | number | null } | null;
}

const cafeWords = /\b(caf[eé]|caffi|coffee|tea ?rooms?|tearooms?|bakery|popty|deli|espresso|patisserie)\b/i;
// Kitchens that serve a closed group rather than the public.
const closedWords = /\b(staff|canteen|school|ysgol|hospital|ysbyty|care home|nursing|prison|barracks|raf)\b/i;

/**
 * Food businesses open to the public. Mobile caterers are left out: their registered
 * address is often the owner's home, and that must not appear on a public map.
 */
export function fromFsa(e: FsaEstablishment): PlaceRow | null {
  const name = clean(e.BusinessName, 120);
  if (!name || !e.FHRSID || closedWords.test(name)) return null;
  let type: PlaceType | null = null;
  if (e.BusinessType === "Restaurant/Cafe/Canteen") type = cafeWords.test(name) ? "cafe" : "restaurant";
  else if (e.BusinessType === "Pub/bar/nightclub") type = "pub";
  else if (e.BusinessType === "Takeaway/sandwich shop") type = cafeWords.test(name) ? "cafe" : "takeaway";
  if (!type) return null;
  const lat = Number(e.geocode?.latitude);
  const lon = Number(e.geocode?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat === 0 || lon === 0) return null;
  const address = [e.AddressLine1, e.AddressLine2, e.AddressLine3, e.AddressLine4]
    .map((l) => clean(l, 100)).filter((l): l is string => !!l && !/^isle of anglesey$/i.test(l) && l.toLowerCase() !== name.toLowerCase()).join(", ");
  const rating = clean(e.RatingValue, 30);
  return {
    source_ref: String(e.FHRSID),
    kind: "eat_drink",
    type,
    name: tidyName(name),
    address: clean(address, 300),
    postcode: cleanPostcode(e.PostCode),
    lat,
    lon,
    hygiene_rating: rating && /^([0-5]|Exempt|AwaitingInspection|AwaitingPublication)$/.test(rating) ? rating : null,
    hygiene_rating_date: e.RatingDate ? e.RatingDate.slice(0, 10) : null,
    source_url: `https://ratings.food.gov.uk/business/${e.FHRSID}`,
  };
}

// ---------------------------------------------------------------------------
// DataMapWales
// ---------------------------------------------------------------------------
export interface WfsFeature {
  id?: string;
  geometry: { type: string; coordinates: unknown } | null;
  properties: Record<string, unknown>;
}

export const datamapLayers = {
  cadw: "geonode:cadw_guardianshipmonuments",
  bathing: "inspire-nrw:EUBathingWaterCompliance",
  awards: "geonode:coast_awards",
  nnr: "inspire-nrw:NRW_NNR",
  lnr: "inspire-nrw:NRW_LNR",
  country_parks: "geonode:country_parks",
} as const;
export type DatamapLayer = keyof typeof datamapLayers;

/** Anglesey and the Menai shore; rows off the island are dropped again by the database. */
export function datamapUrl(layer: DatamapLayer): string {
  const p = new URLSearchParams({
    service: "WFS", version: "2.0.0", request: "GetFeature", typeNames: datamapLayers[layer],
    outputFormat: "application/json", srsName: "EPSG:4326", bbox: "53.12,-4.75,53.44,-4.03,urn:ogc:def:crs:EPSG::4326",
  });
  return `https://datamap.gov.wales/geoserver/ows?${p}`;
}

function pointOf(g: WfsFeature["geometry"]): { lat: number; lon: number } | null {
  if (!g) return null;
  if (g.type === "Point") {
    const [lon, lat] = g.coordinates as number[];
    return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
  }
  // Polygons: the database finds a point inside the shape; this rough centre is a fallback.
  const flat: number[][] = [];
  const walk = (c: unknown) => (Array.isArray(c) && typeof c[0] === "number" ? flat.push(c as number[]) : Array.isArray(c) && c.forEach(walk));
  walk(g.coordinates);
  if (!flat.length) return null;
  return { lon: flat.reduce((s, p) => s + p[0], 0) / flat.length, lat: flat.reduce((s, p) => s + p[1], 0) / flat.length };
}

const areaOf = (g: WfsFeature["geometry"]) =>
  g && (g.type === "Polygon" || g.type === "MultiPolygon") ? (g as PlaceRow["area"]) : null;

export function fromDatamap(layer: DatamapLayer, f: WfsFeature): PlaceRow | null {
  const p = f.properties;
  const pt = pointOf(f.geometry);
  if (!pt) return null;
  const base = { lat: pt.lat, lon: pt.lon, area: areaOf(f.geometry) };
  if (layer === "cadw") {
    const name = clean(p.name, 120);
    if (!name) return null;
    const site = clean(p.site_type, 80) ?? "";
    return {
      ...base, area: null, source_ref: `cadw/${clean(p.sm_number, 20) ?? name}`, kind: "visit",
      type: /castle/i.test(site) ? "castle" : "historic_site", name, name_cy: clean(p.name_cy, 120),
      details: { site_type: site || null, significance: clean(p.site_signi, 60), free: /free/i.test(String(p.paidstatus ?? "")), managed_by: "Cadw" },
    };
  }
  if (layer === "bathing") {
    const name = clean(p.BW_NAME, 120);
    if (!name) return null;
    return { ...base, source_ref: `bathing/${clean(p.BW_ID, 20) ?? name}`, kind: "visit", type: "beach", name: tidyName(name), details: { designated_bathing_water: true } };
  }
  if (layer === "awards") {
    const name = clean(p.name_en, 120);
    if (!name) return null;
    return { ...base, source_ref: `award/${name}`, kind: "visit", type: "beach", name, name_cy: clean(p.enw_cy, 120),
      details: { award_en: clean(p.award_en, 80), award_cy: clean(p.gwobr_cy, 80) } };
  }
  if (layer === "nnr" || layer === "lnr") {
    const name = clean(layer === "nnr" ? p.NNR_Name : p.lnr_name, 120);
    if (!name) return null;
    const code = clean(layer === "nnr" ? p.NNR_Code : p.isis_id, 20) ?? name;
    return { ...base, source_ref: `${layer}/${code}`, kind: "visit", type: "nature_reserve", name: tidyName(name),
      details: { designation: layer === "nnr" ? "National Nature Reserve" : "Local Nature Reserve" } };
  }
  const name = clean(p.name, 120);
  if (!name) return null;
  return { ...base, source_ref: `country_park/${name}`, kind: "visit", type: "country_park", name: tidyName(name), details: { designation: "Country Park" } };
}

// ---------------------------------------------------------------------------
// OpenStreetMap
// ---------------------------------------------------------------------------
export interface OsmElement {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

export function overpassPlacesQuery(): string {
  return `[out:json][timeout:35];
area["ISO3166-2"="GB-AGY"]->.a;
(
  nwr["amenity"~"^(restaurant|cafe|pub|bar|fast_food|ice_cream)$"]["name"](area.a);
  nwr["tourism"~"^(attraction|museum|gallery|viewpoint|zoo|theme_park)$"]["name"](area.a);
  nwr["historic"~"^(castle|monument|ruins|archaeological_site|fort|lighthouse)$"]["name"](area.a);
  nwr["man_made"="lighthouse"]["name"](area.a);
  nwr["natural"="beach"]["name"](area.a);
  nwr["leisure"~"^(nature_reserve|park|garden)$"]["name"](area.a);${sportQuery}
  ${[...sportWanted, ...playgroundsWanted].map((ref) => ref.replace("/", "(") + ");").join(" ")}
);
out center tags;`;
}

function osmType(ref: string, t: Record<string, string>): PlaceType | null {
  switch (t.amenity) {
    case "restaurant": return "restaurant";
    case "cafe": return "cafe";
    case "pub": return "pub";
    case "bar": return "bar";
    case "fast_food": return "takeaway";
    case "ice_cream": return "ice_cream";
  }
  if (t.natural === "beach") return "beach";
  if (t.historic === "castle") return "castle";
  if (t.tourism === "museum") return "museum";
  if (t.tourism === "gallery") return "gallery";
  if (t.tourism === "viewpoint") return "viewpoint";
  if (t.tourism === "zoo") return "zoo";
  if (t.leisure === "nature_reserve") return "nature_reserve";
  if (t.leisure === "garden") return t.access === "private" ? null : "garden";
  if (t.leisure === "park") return "park";
  if (t.leisure === "playground") return "playground";
  if (t.historic || t.man_made === "lighthouse") return "historic_site";
  if (t.tourism === "attraction" || t.tourism === "theme_park") return "attraction";
  return sportType(ref, t);
}

const yes = (v: string | undefined) => v === "yes" || v === "only" || v === "designated";

export function fromOsm(el: OsmElement): PlaceRow | null {
  const t = el.tags ?? {};
  const ref = `${el.type}/${el.id}`;
  const type = osmType(ref, t);
  const sport = type && kindOf(type) === "sport" ? sportNames(ref, t) : null;
  const playground = type === "playground" ? playgroundNames(ref) : null;
  if (type === "playground" && !playground) return null;
  const given = sport ?? playground;
  const name = clean(given ? given.name : t.name, 120);
  const lat = el.lat ?? el.center?.lat;
  const lon = el.lon ?? el.center?.lon;
  if (!name || lat === undefined || lon === undefined) return null;
  if (t.access === "private" || t.disused === "yes" || t["disused:amenity"]) return null;
  if (!type) return null;
  const facilities: Record<string, boolean> = { ...sport?.facilities, ...(playground ? { children: true } : {}) };
  if (t.wheelchair) facilities.wheelchair = t.wheelchair === "yes";
  if (t.dog) facilities.dogs = yes(t.dog) || t.dog === "leashed";
  if (t.outdoor_seating) facilities.outdoor_seating = t.outdoor_seating === "yes";
  if (t["diet:vegetarian"]) facilities.vegetarian = yes(t["diet:vegetarian"]) || t["diet:vegetarian"] === "limited";
  if (t["diet:vegan"]) facilities.vegan = yes(t["diet:vegan"]) || t["diet:vegan"] === "limited";
  if (t["diet:gluten_free"]) facilities.gluten_free = yes(t["diet:gluten_free"]) || t["diet:gluten_free"] === "limited";
  if (t.takeaway) facilities.takeaway = yes(t.takeaway);
  if (t.toilets) facilities.toilets = t.toilets === "yes";
  if (t.fee) facilities.free_entry = t.fee === "no";
  const address = [t["addr:housenumber"] && t["addr:street"] ? `${t["addr:housenumber"]} ${t["addr:street"]}` : t["addr:street"], t["addr:city"] ?? t["addr:village"]]
    .filter(Boolean).join(", ");
  return {
    source_ref: ref,
    kind: kindOf(type),
    type,
    name,
    name_cy: clean(given ? given.name_cy : t["name:cy"], 120),
    address: clean(address, 300),
    postcode: cleanPostcode(t["addr:postcode"]),
    telephone: clean(t.phone ?? t["contact:phone"], 40),
    website: cleanWebsite(sport?.website ?? t.website ?? t["contact:website"]),
    lat,
    lon,
    cuisine: (t.cuisine ?? "").split(";").map((c) => c.trim().toLowerCase().replace(/[^a-z_]/g, "")).filter(Boolean).slice(0, 6),
    facilities,
    opening_hours: clean(t.opening_hours, 300),
    details: { ...(t.description ? { description: clean(t.description, 500) } : {}), ...(t.wikidata ? { wikidata: clean(t.wikidata, 20) } : {}) },
    source_url: `https://www.openstreetmap.org/${el.type}/${el.id}`,
  };
}

const nameKey = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");

/** A coastal award belongs to the bathing water of the same name: one beach, not two. */
export function mergeBeachAwards(rows: PlaceRow[]): PlaceRow[] {
  const beaches = new Map(rows.filter((r) => r.source_ref.startsWith("bathing/")).map((r) => [nameKey(r.name), r]));
  return rows.filter((r) => {
    if (!r.source_ref.startsWith("award/")) return true;
    const beach = beaches.get(nameKey(r.name));
    if (!beach) return true;
    beach.name = r.name;
    beach.name_cy = r.name_cy ?? beach.name_cy;
    beach.details = { ...beach.details, ...r.details };
    return false;
  });
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Every place in an OpenStreetMap answer, with each sports venue listed once. */
export const osmPlaces = (elements: OsmElement[]): PlaceRow[] => mergeSport(elements.map(fromOsm).filter((r) => r !== null));
