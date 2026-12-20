// Pure helpers for the business prospect import: open-data records → prospect rows.
// Sources: OpenStreetMap via Overpass (© OpenStreetMap contributors, ODbL) and the
// Food Standards Agency ratings API (Open Government Licence). Shared with unit tests.

export interface ProspectRow {
  source: "openstreetmap" | "fsa";
  source_ref: string;
  name: string;
  category: string | null;
  lat: number | null;
  lon: number | null;
  address: string | null;
  postcode: string | null;
  telephone: string | null;
  website: string | null;
  email: string | null;
}

export interface OsmElement {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

export interface FsaEstablishment {
  FHRSID: number;
  BusinessName?: string;
  BusinessType?: string;
  AddressLine1?: string;
  AddressLine2?: string;
  AddressLine3?: string;
  AddressLine4?: string;
  PostCode?: string;
  Phone?: string;
  geocode?: { longitude?: string | number | null; latitude?: string | number | null } | null;
}

/** Overpass query: named businesses inside the Isle of Anglesey county boundary. */
export function overpassQuery(): string {
  const keys = ["shop", "craft", "office", "amenity", "tourism", "healthcare", "leisure"];
  const amenity = "restaurant|cafe|pub|bar|fast_food|ice_cream|taxi|veterinary|car_repair|car_wash|driving_school|dentist|pharmacy";
  const tourism = "hotel|guest_house|camp_site|caravan_site|hostel|chalet|apartment|attraction|museum|gallery|zoo|theme_park";
  const leisure = "fitness_centre|sports_centre|golf_course|horse_riding|marina|water_park|escape_game";
  const body = keys.map((k) => {
    const filter = k === "amenity" ? `["amenity"~"^(${amenity})$"]`
      : k === "tourism" ? `["tourism"~"^(${tourism})$"]`
      : k === "leisure" ? `["leisure"~"^(${leisure})$"]`
      : `["${k}"]`;
    return `nwr${filter}["name"](area.a);`;
  }).join("\n  ");
  return `[out:json][timeout:120];\narea["ISO3166-2"="GB-AGY"]->.a;\n(\n  ${body}\n);\nout center tags;`;
}

const tradeCrafts: Record<string, string> = {
  plumber: "plumbers", electrician: "electricians", builder: "builders", carpenter: "builders", roofer: "builders",
  stonemason: "builders", plasterer: "builders", tiler: "builders", glaziery: "builders", painter: "trades",
  hvac: "plumbers", heating_engineer: "plumbers", gardener: "gardening", landscaper: "gardening",
  cleaning: "cleaning", window_construction: "builders", locksmith: "trades", joiner: "builders",
  brewery: "food-producers", distillery: "food-producers", winery: "food-producers", cheese: "food-producers",
  confectionery: "food-producers", bakery: "food-producers",
};

const foodShops = new Set(["bakery", "butcher", "deli", "farm", "greengrocer", "seafood", "cheese", "confectionery", "alcohol", "beverages", "wine"]);
const beautyShops = new Set(["hairdresser", "beauty", "massage", "cosmetics", "tattoo", "nail_salon", "barber"]);

/** Maps OpenStreetMap tags to a business category slug, or null when it isn't a business we list. */
export function categoryFromOsm(tags: Record<string, string>): string | null {
  const { amenity, shop, craft, office, tourism, healthcare, leisure } = tags;
  if (amenity) {
    if (amenity === "fast_food") return "takeaways";
    if (amenity === "restaurant" || amenity === "cafe" || amenity === "ice_cream") return "cafes-restaurants";
    if (amenity === "pub" || amenity === "bar") return "pubs-bars";
    if (amenity === "taxi") return "taxis";
    if (amenity === "veterinary") return "pets";
    if (amenity === "car_repair" || amenity === "car_wash") return "garages";
    if (amenity === "dentist" || amenity === "pharmacy") return "wellbeing";
    if (amenity === "driving_school") return "professional";
  }
  if (tourism) {
    if (["hotel", "guest_house", "camp_site", "caravan_site", "hostel", "chalet", "apartment"].includes(tourism)) return "accommodation";
    return "attractions";
  }
  if (leisure) return leisure === "fitness_centre" ? "wellbeing" : "attractions";
  if (craft) return tradeCrafts[craft] ?? "trades";
  if (shop) {
    if (shop === "vacant" || shop === "no") return null;
    if (beautyShops.has(shop)) return "hair-beauty";
    if (shop === "car_repair" || shop === "car" || shop === "tyres" || shop === "motorcycle") return "garages";
    if (shop === "pet" || shop === "pet_grooming") return "pets";
    if (shop === "farm" || shop === "agrarian") return "agriculture";
    if (foodShops.has(shop)) return "retail";
    if (shop === "computer" || shop === "mobile_phone") return "it-web";
    return "retail";
  }
  if (healthcare) return "wellbeing";
  if (office) {
    if (office === "it") return "it-web";
    if (["government", "political_party", "religion", "association", "ngo", "charity", "educational_institution"].includes(office)) return null;
    return "professional";
  }
  return null;
}

const clean = (v: string | undefined | null, max: number): string | null => {
  const s = (v ?? "").replace(/\s+/g, " ").trim();
  return s ? s.slice(0, max) : null;
};

/** Accepts http(s) URLs only; bare domains get https://. */
export function cleanWebsite(v: string | undefined | null): string | null {
  const s = clean(v, 500);
  if (!s) return null;
  const url = /^https?:\/\//i.test(s) ? s : /^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(s) ? `https://${s}` : null;
  return url && !/\s/.test(url) ? url : null;
}

/** UK postcode, normalised to upper case with one space, or null. */
export function cleanPostcode(v: string | undefined | null): string | null {
  const s = (v ?? "").toUpperCase().replace(/\s+/g, "");
  const m = /^([A-Z]{1,2}\d[A-Z\d]?)(\d[A-Z]{2})$/.exec(s);
  return m ? `${m[1]} ${m[2]}` : null;
}

export function fromOsm(el: OsmElement): ProspectRow | null {
  const tags = el.tags ?? {};
  const name = clean(tags.name, 120);
  if (!name || name.length < 2) return null;
  if (tags.disused || tags["disused:shop"] || tags.abandoned) return null;
  const category = categoryFromOsm(tags);
  if (!category) return null;
  const lat = el.lat ?? el.center?.lat ?? null;
  const lon = el.lon ?? el.center?.lon ?? null;
  const street = [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" ");
  const address = [tags["addr:housename"], street, tags["addr:city"] ?? tags["addr:place"]].filter(Boolean).join(", ");
  const email = clean(tags.email ?? tags["contact:email"], 200);
  return {
    source: "openstreetmap",
    source_ref: `${el.type}/${el.id}`,
    name,
    category,
    lat, lon,
    address: clean(address, 300),
    postcode: cleanPostcode(tags["addr:postcode"]),
    telephone: clean((tags.phone ?? tags["contact:phone"] ?? "").split(";")[0], 40),
    website: cleanWebsite(tags.website ?? tags["contact:website"]),
    email: email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : null,
  };
}

const fsaTypes: Record<string, string | null> = {
  "Restaurant/Cafe/Canteen": "cafes-restaurants",
  "Pub/bar/nightclub": "pubs-bars",
  "Takeaway/sandwich shop": "takeaways",
  "Mobile caterer": "takeaways",
  "Hotel/bed & breakfast/guest house": "accommodation",
  "Retailers - other": "retail",
  "Retailers - supermarkets/hypermarkets": "retail",
  "Manufacturers/packers": "food-producers",
  "Farmers/growers": "agriculture",
  "Other catering premises": "hospitality",
  // Not businesses we approach: schools, care homes, hospitals, distributors, importers.
  "School/college/university": null,
  "Hospitals/Childcare/Caring Premises": null,
  "Caring Premises": null,
  "Distributors/Transporters": null,
  "Importers/Exporters": null,
};

export function fromFsa(e: FsaEstablishment): ProspectRow | null {
  const name = clean(e.BusinessName, 120);
  if (!name || name.length < 2 || !e.FHRSID) return null;
  const category = e.BusinessType && e.BusinessType in fsaTypes ? fsaTypes[e.BusinessType] : null;
  if (!category) return null;
  const lat = Number(e.geocode?.latitude);
  const lon = Number(e.geocode?.longitude);
  const address = [e.AddressLine1, e.AddressLine2, e.AddressLine3, e.AddressLine4].map((l) => clean(l, 100)).filter(Boolean).join(", ");
  return {
    source: "fsa",
    source_ref: String(e.FHRSID),
    name,
    category,
    lat: Number.isFinite(lat) && lat !== 0 ? lat : null,
    lon: Number.isFinite(lon) && lon !== 0 ? lon : null,
    address: clean(address, 300),
    postcode: cleanPostcode(e.PostCode),
    telephone: clean(e.Phone, 40),
    website: null,
    email: null,
  };
}

const norm = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");

/**
 * Drops Food Standards Agency rows that are already in the OpenStreetMap results
 * (same name and postcode), so one business doesn't appear twice. OSM rows win because
 * they usually carry a website and opening details.
 */
export function mergeSources(osm: ProspectRow[], fsa: ProspectRow[]): ProspectRow[] {
  const seen = new Set(osm.filter((r) => r.postcode).map((r) => `${norm(r.name)}|${r.postcode}`));
  return [...osm, ...fsa.filter((r) => !r.postcode || !seen.has(`${norm(r.name)}|${r.postcode}`))];
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
