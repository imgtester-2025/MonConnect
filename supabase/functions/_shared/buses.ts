// Shared, dependency-free helpers for live bus positions from the Bus Open Data Service
// (SIRI-VM). Unit-tested in tests/unit/buses.test.ts.
//
// Rule: a position is only ever shown with the time the bus itself reported it. Old
// positions are dropped, never moved or guessed, so a bus that stops reporting disappears.

export interface BusActivity {
  vehicle: string;
  operator: string;
  line: string;
  direction: string | null;
  destination: string | null;
  lat: number;
  lon: number;
  bearing: number | null;
  recorded_at: string;
}

export interface LiveBus extends BusActivity {
  age_seconds: number;
}

export interface BusFeed {
  status: "live" | "unavailable";
  generated_at: string | null;
  vehicles: LiveBus[];
  source: string;
  /** Why there are no positions, for whoever runs the site. Never includes the key. */
  reason?: UnavailableReason;
}

export type UnavailableReason = "no_key" | "key_refused" | "source_error" | "source_unreachable";

/** The key as it was meant: without the spaces, line breaks, quotes or "api_key=" a paste can bring. */
export const cleanKey = (raw: string) => raw.replace(/["'\s\u200b\ufeff]/g, "").replace(/^api_key=/i, "");

/** What a failed answer from the bus service means. 401 is a refused key. */
export const reasonFor = (httpStatus: number | null): UnavailableReason =>
  httpStatus === null ? "source_unreachable" : httpStatus === 401 ? "key_refused" : "source_error";

export const busSource = "Bus Open Data Service (Open Government Licence)";

/** The island and the Menai shore (lon/lat), the area asked of the datafeed. */
export const busArea = { minLon: -4.75, minLat: 53.12, maxLon: -4.03, maxLat: 53.44 };

export function busFeedUrl(base: string, key: string): string {
  const p = new URLSearchParams({
    boundingBox: [busArea.minLon, busArea.minLat, busArea.maxLon, busArea.maxLat].join(","),
    api_key: key,
  });
  return `${base}${base.includes("?") ? "&" : "?"}${p}`;
}

const decode = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/** The text of the first <tag> in an XML fragment (namespace prefixes allowed). */
function tag(xml: string, name: string): string | null {
  const m = xml.match(new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${name}>`));
  if (!m) return null;
  const v = decode(m[1].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
  return v || null;
}

const text = (v: string | null, max: number) => (v ? v.replace(/_/g, " ").replace(/\s+/g, " ").trim().slice(0, max) || null : null);

/** Every vehicle activity in a SIRI-VM document. Anything malformed is skipped. */
export function parseSiriVm(xml: string): BusActivity[] {
  const out: BusActivity[] = [];
  const blocks = xml.match(/<(?:\w+:)?VehicleActivity\b[\s\S]*?<\/(?:\w+:)?VehicleActivity>/g) ?? [];
  for (const b of blocks) {
    const recorded = tag(b, "RecordedAtTime");
    const lat = Number(tag(b, "Latitude"));
    const lon = Number(tag(b, "Longitude"));
    const vehicle = text(tag(b, "VehicleRef"), 40);
    const operator = text(tag(b, "OperatorRef"), 10)?.toUpperCase() ?? null;
    const line = text(tag(b, "PublishedLineName") ?? tag(b, "LineRef"), 12);
    if (!recorded || !Number.isFinite(Date.parse(recorded)) || !vehicle || !operator || !line) continue;
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) continue;
    const bearing = Number(tag(b, "Bearing"));
    const direction = text(tag(b, "DirectionRef"), 20)?.toLowerCase() ?? null;
    out.push({
      vehicle,
      operator,
      line,
      direction,
      destination: text(tag(b, "DestinationName"), 80),
      lat: Math.round(lat * 1e5) / 1e5,
      lon: Math.round(lon * 1e5) / 1e5,
      bearing: tag(b, "Bearing") !== null && Number.isFinite(bearing) && bearing >= 0 && bearing <= 360 ? Math.round(bearing) : null,
      recorded_at: new Date(Date.parse(recorded)).toISOString(),
    });
  }
  return out;
}

/**
 * The buses to show: inside the area, reported within maxAgeSeconds (a little future skew
 * is allowed), one entry per vehicle (its latest report), nearest-to-now first.
 */
export function liveBuses(acts: BusActivity[], now: number, maxAgeSeconds: number): LiveBus[] {
  const latest = new Map<string, LiveBus>();
  for (const a of acts) {
    if (a.lat < busArea.minLat || a.lat > busArea.maxLat || a.lon < busArea.minLon || a.lon > busArea.maxLon) continue;
    const age = Math.round((now - Date.parse(a.recorded_at)) / 1000);
    if (age > maxAgeSeconds || age < -120) continue;
    const key = `${a.operator}:${a.vehicle}`;
    const bus = { ...a, age_seconds: Math.max(0, age) };
    const seen = latest.get(key);
    if (!seen || bus.age_seconds < seen.age_seconds) latest.set(key, bus);
  }
  return [...latest.values()].sort((x, y) => x.line.localeCompare(y.line, "en", { numeric: true }) || x.age_seconds - y.age_seconds);
}

export const unavailableBuses = (reason: UnavailableReason): BusFeed => ({ status: "unavailable", generated_at: null, vehicles: [], source: busSource, reason });
