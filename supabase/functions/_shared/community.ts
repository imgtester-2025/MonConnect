// Pure helpers for the Communities import: official and open data → community service rows.
// Sources: DataMapWales GP sites (OGL), police.uk neighbourhoods (OGL), OpenStreetMap via
// Overpass (ODbL). Shared with unit tests.

export type ServiceKind = "gp_surgery" | "pharmacy" | "dentist" | "police_team" | "library" | "post_office" | "hospital" | "bus_route" | "defibrillator";

export interface ServiceRow {
  kind: ServiceKind;
  source_ref: string;
  name: string;
  name_cy?: string | null;
  address?: string | null;
  postcode?: string | null;
  telephone?: string | null;
  website?: string | null;
  email?: string | null;
  lat?: number | null;
  lon?: number | null;
  area?: GeoJsonGeometry | null;
  details?: Record<string, unknown>;
  source_url?: string | null;
}

export type GeoJsonGeometry =
  | { type: "Polygon"; coordinates: number[][][] }
  | { type: "MultiLineString"; coordinates: number[][][] };

/** Isle of Anglesey local authority code. */
export const ANGLESEY_LA = "W06000001";
/** police.uk neighbourhood ids for Anglesey start with this prefix (North Wales Police). */
export const ANGLESEY_POLICE_PREFIX = "YMW";

const clean = (v: unknown, max: number): string | null => {
  const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  return s ? s.slice(0, max) : null;
};

// ---------------------------------------------------------------------------
// DataMapWales GP surgeries (main sites and branch surgeries)
// ---------------------------------------------------------------------------
export interface GpFeature {
  properties: { wcode?: string; practicename?: string; mainpracticename?: string; latitude?: number; longitude?: number; lacode?: string };
}

export function datamapWfsUrl(layer: string): string {
  const params = new URLSearchParams({
    service: "WFS", version: "2.0.0", request: "GetFeature", outputFormat: "application/json",
    srsName: "EPSG:4326", typeNames: `geonode:${layer}`, CQL_FILTER: `lacode='${ANGLESEY_LA}'`,
  });
  return `https://datamap.gov.wales/geoserver/ows?${params.toString()}`;
}

export function fromGp(f: GpFeature, branch: boolean): ServiceRow | null {
  const p = f.properties ?? {};
  const name = clean(p.practicename, 160);
  if (!name || !p.wcode || p.lacode !== ANGLESEY_LA) return null;
  if (typeof p.latitude !== "number" || typeof p.longitude !== "number") return null;
  const main = clean(p.mainpracticename, 160);
  return {
    kind: "gp_surgery",
    source_ref: `gp/${p.wcode}`,
    name,
    lat: p.latitude,
    lon: p.longitude,
    details: { practice_code: p.wcode, branch, ...(branch && main && main !== name ? { main_practice: main } : {}) },
    source_url: "https://datamap.gov.wales/layergroups/geonode:gp_sites_ogl",
  };
}

// ---------------------------------------------------------------------------
// police.uk neighbourhood teams
// ---------------------------------------------------------------------------
export interface PoliceNeighbourhood {
  id: string;
  name: string;
  url_force?: string;
  centre?: { latitude: string; longitude: string };
  contact_details?: { email?: string; telephone?: string; twitter?: string; facebook?: string; web?: string };
}
export interface PoliceOfficer {
  name: string;
  rank?: string;
}

/** police.uk boundaries are lists of {latitude, longitude} strings; closes the ring. */
export function boundaryPolygon(points: { latitude: string; longitude: string }[]): GeoJsonGeometry | null {
  const ring = points.map((p) => [Number(p.longitude), Number(p.latitude)]).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  if (ring.length < 3) return null;
  const [fx, fy] = ring[0];
  const [lx, ly] = ring[ring.length - 1];
  if (fx !== lx || fy !== ly) ring.push([fx, fy]);
  return { type: "Polygon", coordinates: [ring] };
}

export function fromPolice(n: PoliceNeighbourhood, boundary: GeoJsonGeometry | null, officers: PoliceOfficer[]): ServiceRow | null {
  if (!n.id?.startsWith(ANGLESEY_POLICE_PREFIX)) return null;
  const lat = Number(n.centre?.latitude);
  const lon = Number(n.centre?.longitude);
  const contact = n.contact_details ?? {};
  const url = clean(n.url_force, 300);
  return {
    kind: "police_team",
    source_ref: `north-wales/${n.id}`,
    name: clean(n.name, 160) ?? n.id,
    telephone: clean(contact.telephone, 40),
    email: clean(contact.email, 200),
    website: clean(contact.web, 300),
    lat: Number.isFinite(lat) ? lat : null,
    lon: Number.isFinite(lon) ? lon : null,
    area: boundary,
    // Names and ranks only, as police.uk publishes them.
    details: { neighbourhood_id: n.id, officers: officers.slice(0, 12).map((o) => ({ name: clean(o.name, 80), rank: clean(o.rank, 60) })) },
    source_url: url && /^https:\/\//.test(url) ? url : null,
  };
}

// ---------------------------------------------------------------------------
// OpenStreetMap: pharmacies, dentists, libraries, post offices, hospitals, defibrillators, bus routes
// ---------------------------------------------------------------------------
export interface OsmElement {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
  members?: { type: string; role?: string; geometry?: { lat: number; lon: number }[] }[];
}

export function overpassServicesQuery(): string {
  return `[out:json][timeout:180];
area["ISO3166-2"="GB-AGY"]->.a;
(
  nwr["amenity"~"^(pharmacy|dentist|library|post_office|hospital)$"](area.a);
  nwr["emergency"="defibrillator"](area.a);
);
out center tags;
relation["type"="route"]["route"="bus"](area.a);
out geom tags;`;
}

const amenityKinds: Record<string, ServiceKind> = {
  pharmacy: "pharmacy", dentist: "dentist", library: "library", post_office: "post_office", hospital: "hospital",
};

export function cleanPostcode(v: string | undefined | null): string | null {
  const s = (v ?? "").toUpperCase().replace(/\s+/g, "");
  const m = /^([A-Z]{1,2}\d[A-Z\d]?)(\d[A-Z]{2})$/.exec(s);
  return m ? `${m[1]} ${m[2]}` : null;
}

function website(v: string | undefined): string | null {
  const s = clean(v, 300);
  if (!s) return null;
  if (/^https?:\/\/\S+$/i.test(s)) return s;
  return /^[a-z0-9.-]+\.[a-z]{2,}(\/\S*)?$/i.test(s) ? `https://${s}` : null;
}

export function fromOsmService(el: OsmElement): ServiceRow | null {
  const tags = el.tags ?? {};
  const kind = amenityKinds[tags.amenity ?? ""];
  if (!kind) return null;
  if (tags.disused || tags["disused:amenity"] || tags.access === "private") return null;
  const name = clean(tags.name ?? tags.operator ?? tags.brand, 160);
  if (!name) return null;
  const lat = el.lat ?? el.center?.lat ?? null;
  const lon = el.lon ?? el.center?.lon ?? null;
  if (lat === null || lon === null) return null;
  const street = [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" ");
  const address = [tags["addr:housename"], street, tags["addr:city"] ?? tags["addr:place"] ?? tags["addr:village"]].filter(Boolean).join(", ");
  const email = clean(tags.email ?? tags["contact:email"], 200);
  return {
    kind,
    source_ref: `${el.type}/${el.id}`,
    name,
    name_cy: clean(tags["name:cy"], 160),
    address: clean(address, 300),
    postcode: cleanPostcode(tags["addr:postcode"]),
    telephone: clean((tags.phone ?? tags["contact:phone"] ?? "").split(";")[0], 40),
    website: website(tags.website ?? tags["contact:website"]),
    email: email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : null,
    lat, lon,
    details: tags.opening_hours ? { opening_hours: clean(tags.opening_hours, 200) } : {},
    source_url: `https://www.openstreetmap.org/${el.type}/${el.id}`,
  };
}

/** A defibrillator open to the public. The cabinet code is dropped even if someone mapped it: 999 gives it out. */
export function fromOsmDefibrillator(el: OsmElement): ServiceRow | null {
  const tags = el.tags ?? {};
  if (tags.emergency !== "defibrillator" || ["private", "no"].includes(tags.access ?? "")) return null;
  const lat = el.lat ?? el.center?.lat ?? null;
  const lon = el.lon ?? el.center?.lon ?? null;
  if (lat === null || lon === null) return null;
  const where = clean(tags["defibrillator:location"] ?? tags["defibrillator:location:en"] ?? tags.location_description, 160);
  const whereCy = clean(tags["defibrillator:location:cy"], 160);
  const hours = clean(tags.opening_hours, 200);
  // Mappers mark phone boxes and outside walls "indoor" too; only a device inside a building counts.
  const indoor = tags.indoor === "yes" && !tags.booth && !/outside|outer|exterior|external/i.test(where ?? "");
  return {
    kind: "defibrillator",
    source_ref: `${el.type}/${el.id}`,
    name: "Defibrillator",
    name_cy: "Diffibriliwr",
    lat, lon,
    details: {
      ...(where ? { location_en: where } : {}),
      ...(whereCy ? { location_cy: whereCy } : {}),
      ...(indoor ? { indoor } : {}),
      ...(hours ? { opening_hours: hours } : {}),
    },
    source_url: `https://www.openstreetmap.org/${el.type}/${el.id}`,
  };
}

/** A bus route relation with its ways as a line, for matching the communities it passes through. */
export function fromOsmBusRoute(el: OsmElement): ServiceRow | null {
  const tags = el.tags ?? {};
  if (el.type !== "relation" || tags.route !== "bus") return null;
  const ref = clean(tags.ref, 20);
  const name = clean(tags.name, 160) ?? (ref ? `Bus ${ref}` : null);
  if (!name) return null;
  const lines = (el.members ?? [])
    .filter((m) => m.type === "way" && (m.role ?? "") === "" && (m.geometry?.length ?? 0) >= 2)
    .map((m) => m.geometry!.map((g) => [Math.round(g.lon * 1e5) / 1e5, Math.round(g.lat * 1e5) / 1e5]));
  if (!lines.length) return null;
  return {
    kind: "bus_route",
    source_ref: `relation/${el.id}`,
    name,
    area: { type: "MultiLineString", coordinates: lines },
    details: {
      ...(ref ? { ref } : {}),
      ...(tags.operator ? { operator: clean(tags.operator, 120) } : {}),
      ...(tags.from ? { from: clean(tags.from, 80) } : {}),
      ...(tags.to ? { to: clean(tags.to, 80) } : {}),
    },
    source_url: `https://www.openstreetmap.org/relation/${el.id}`,
  };
}

/** One row per route number and direction pair: keeps the longer variant of duplicates. */
export function dedupeBusRoutes(rows: ServiceRow[]): ServiceRow[] {
  const best = new Map<string, ServiceRow>();
  const length = (r: ServiceRow) => (r.area?.type === "MultiLineString" ? r.area.coordinates.reduce((n, l) => n + l.length, 0) : 0);
  for (const r of rows) {
    const ref = String(r.details?.ref ?? r.name);
    const ends = [r.details?.from, r.details?.to].map(String).sort().join("|");
    const key = `${ref}|${ends}`;
    const current = best.get(key);
    if (!current || length(r) > length(current)) best.set(key, r);
  }
  return [...best.values()];
}
