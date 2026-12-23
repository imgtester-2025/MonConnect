// Shared, dependency-free helpers for the travel Edge Functions (unit-tested in tests/unit).

export type StopMode = "bus" | "coach" | "rail" | "ferry" | "taxi";

export interface StopRow {
  atco_code: string;
  name: string;
  indicator: string | null;
  street: string | null;
  landmark: string | null;
  bearing: string | null;
  stop_type: string;
  mode: StopMode;
  lat: number;
  lon: number;
}

export interface NaptanFeature {
  geometry: { type: string; coordinates: unknown } | null;
  properties: Record<string, unknown>;
}

const clean = (v: unknown, max: number): string | null => {
  const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  return s && !/^(null|n\/a|-+)$/i.test(s) ? s.slice(0, max) : null;
};

// NaPTAN stop types we list, and what they are. Entrances (RSE), metro and airport gates are left out.
const modes: Record<string, StopMode> = { BCT: "bus", BCS: "bus", BCQ: "bus", RLY: "rail", FER: "ferry", FBT: "ferry", TXR: "taxi", STR: "taxi" };

/** Anglesey plus Bangor and the Menai shore, in British National Grid (the database keeps only stops near the island). */
export function naptanUrl(): string {
  const p = new URLSearchParams({
    service: "WFS", version: "2.0.0", request: "GetFeature", typeNames: "geonode:naptan_wales_feb_26",
    outputFormat: "application/json", srsName: "EPSG:4326", bbox: "215000,355000,266000,397000,EPSG:27700",
  });
  return `https://datamap.gov.wales/geoserver/ows?${p}`;
}

/** NaPTAN indicators are often abbreviations: "opp" → "opposite", "nr" → "near". */
export function indicatorText(v: unknown): string | null {
  const s = clean(v, 40);
  if (!s) return null;
  const words: Record<string, string> = { opp: "opposite", nr: "near", adj: "adjacent", o_s: "outside", os: "outside", o: "outside", bef: "before", aft: "after" };
  return words[s.toLowerCase().replace(/[./]/g, "").replace(" ", "_")] ?? s;
}

export function fromNaptan(f: NaptanFeature): StopRow | null {
  const p = f.properties;
  if (String(p.status ?? "active").toLowerCase() !== "active") return null;
  const type = clean(p.stoptype, 3)?.toUpperCase() ?? "";
  const mode = modes[type];
  const atco = clean(p.atcocode, 20)?.toUpperCase() ?? "";
  const name = clean(p.commonname, 120);
  if (!mode || !name || !/^[0-9A-Z]{4,20}$/.test(atco) || !f.geometry) return null;
  let c = f.geometry.coordinates as unknown;
  while (Array.isArray(c) && Array.isArray(c[0])) c = c[0];
  const [lon, lat] = (Array.isArray(c) ? c : []) as number[];
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const bearing = clean(p.bearing, 2)?.toUpperCase() ?? null;
  return {
    atco_code: atco, name, indicator: indicatorText(p.indicator), street: clean(p.street, 120), landmark: clean(p.landmark, 120),
    bearing: bearing && /^(N|NE|E|SE|S|SW|W|NW)$/.test(bearing) ? bearing : null, stop_type: type, mode, lat, lon,
  };
}

// ---------------------------------------------------------------------------
// National Rail Live Departure Board (LDBWS, JSON form from the Rail Data Marketplace)
// ---------------------------------------------------------------------------
export interface Departure {
  scheduled: string;
  expected: string;
  platform: string | null;
  destination: string;
  via: string | null;
  operator: string | null;
  cancelled: boolean;
  delayed: boolean;
  reason: string | null;
  calling_at: string[];
}
export interface Board {
  status: "live" | "unavailable";
  station: string | null;
  generated_at: string | null;
  messages: string[];
  departures: Departure[];
  source: string;
  /** Only when unavailable: why, so a wrong key can be told apart from a service that is down. */
  reason?: RailUnavailableReason;
}

export type RailUnavailableReason = "no_key" | "key_refused" | "too_many_requests" | "source_error" | "source_unreachable";

/** The consumer key as it was meant: without the spaces, line breaks, quotes or "x-apikey:" a paste can bring. */
export const cleanRailKey = (raw: string) => raw.replace(/["'\s\u200b\ufeff]/g, "").replace(/^x-apikey[:=]/i, "");

/** What a failed answer from the rail service means. 401 and 403 are a wrong key, or one for another product. */
export function railReasonFor(httpStatus: number | null): RailUnavailableReason {
  if (httpStatus === null) return "source_unreachable";
  if (httpStatus === 401 || httpStatus === 403) return "key_refused";
  return httpStatus === 429 ? "too_many_requests" : "source_error";
}

interface LdbLocation { locationName?: string; via?: string | null }
interface LdbService {
  std?: string; etd?: string; platform?: string | null; operator?: string | null; isCancelled?: boolean;
  cancelReason?: string | null; delayReason?: string | null; destination?: LdbLocation[];
  subsequentCallingPoints?: { callingPoint?: { locationName?: string }[] }[];
}
interface LdbBoard { generatedAt?: string; locationName?: string; nrccMessages?: ({ Value?: string; value?: string } | string)[]; trainServices?: LdbService[] | null }

export const railSource = "National Rail Enquiries";

/** Turns a departure board response into what the site shows. Station messages lose their HTML. */
export function boardFromLdb(b: LdbBoard): Board {
  const strip = (s: string) => s.replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
  return {
    status: "live",
    station: b.locationName ?? null,
    generated_at: b.generatedAt ?? null,
    messages: (b.nrccMessages ?? []).map((m) => strip(typeof m === "string" ? m : m.Value ?? m.value ?? "")).filter(Boolean).slice(0, 5),
    departures: (b.trainServices ?? []).slice(0, 12).map((s) => {
      const expected = s.etd ?? "";
      const dest = s.destination ?? [];
      return {
        scheduled: s.std ?? "",
        expected,
        platform: s.platform ?? null,
        destination: dest.map((d) => d.locationName).filter(Boolean).join(" & "),
        via: dest[0]?.via ?? null,
        operator: s.operator ?? null,
        cancelled: !!s.isCancelled || expected === "Cancelled",
        delayed: expected === "Delayed" || /^\d{2}:\d{2}$/.test(expected),
        reason: (s.isCancelled ? s.cancelReason : s.delayReason) ?? null,
        calling_at: (s.subsequentCallingPoints?.[0]?.callingPoint ?? []).map((c) => c.locationName ?? "").filter(Boolean),
      };
    }),
    source: railSource,
  };
}

export const unavailableBoard = (reason: RailUnavailableReason): Board => ({ status: "unavailable", station: null, generated_at: null, messages: [], departures: [], source: railSource, reason });
