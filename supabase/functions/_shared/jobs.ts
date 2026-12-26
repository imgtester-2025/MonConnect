// Turns Adzuna's search results into jobs for the jobs board. Shared by the fetch-jobs function and its tests.
// Adzuna's terms: show only the short extract it gives, link every advert to it, and take closed jobs down.
import { excerpt, plainText } from "./feeds.ts";

export const adzunaApi = "https://api.adzuna.com/v1/api/jobs/gb/search";
export const perPage = 50;

export interface JobsPlan {
  started_at: string;
  where: string;
  distance_km: number;
  max_days: number;
  max_pages: number;
}

export interface FeedJob {
  ref: string;
  title: string;
  employer: string | null;
  summary: string | null;
  category: string;
  hours: "full_time" | "part_time" | null;
  contract: "permanent" | "temporary" | null;
  /** Pounds a year, and only when the advert gives them. */
  pay_min: number | null;
  pay_max: number | null;
  location: string | null;
  /** The advert's own area says Anglesey. */
  on_island: boolean;
  /** The location names somewhere more exact than the island. */
  has_town: boolean;
  lat: number | null;
  lon: number | null;
  url: string;
  posted_at: string | null;
}

/** Adzuna's own categories, as the jobs board groups them. */
const categories: Record<string, string> = {
  "healthcare-nursing-jobs": "care", "social-work-jobs": "care",
  "hospitality-catering-jobs": "hospitality", "travel-jobs": "hospitality",
  "retail-jobs": "retail", "sales-jobs": "retail", "customer-services-jobs": "retail",
  "teaching-jobs": "education",
  "trade-construction-jobs": "trades", "maintenance-jobs": "trades",
  "logistics-warehouse-jobs": "driving",
  "admin-jobs": "office", "accounting-finance-jobs": "office", "hr-jobs": "office", "legal-jobs": "office", "property-jobs": "office", "consultancy-jobs": "office",
  "engineering-jobs": "engineering", "it-jobs": "engineering", "manufacturing-jobs": "engineering", "scientific-qa-jobs": "engineering", "energy-oil-gas-jobs": "engineering",
  "domestic-help-cleaning-jobs": "cleaning",
  "creative-design-jobs": "creative", "pr-advertising-marketing-jobs": "creative",
};

const island = /\b(isle of anglesey|anglesey|ynys m[oô]n|sir f[oô]n)\b/i;
type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === "object" ? (v as Raw) : {});
const text = (v: unknown) => (typeof v === "string" ? plainText(v) : "");
const number = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

/** An advert's address, if it really is one of Adzuna's. */
export function adzunaLink(value: unknown): string | null {
  try {
    const u = new URL(String(value));
    if (!/^https?:$/.test(u.protocol) || !/(^|\.)adzuna\.co\.uk$/.test(u.hostname) || u.port || u.username) return null;
    u.protocol = "https:";
    return u.toString();
  } catch {
    return null;
  }
}

function toJob(raw: Raw): FeedJob | null {
  const url = adzunaLink(raw.redirect_url);
  const title = text(raw.title);
  const ref = raw.id === undefined || raw.id === null ? "" : String(raw.id);
  if (!url || !ref || title.length < 3) return null;
  const place = obj(raw.location);
  const area = Array.isArray(place.area) ? place.area.map(text) : [];
  const location = text(place.display_name) || null;
  // Adzuna fills in its own estimate when an advert gives no pay. That isn't the employer's figure, so leave it out.
  // Small numbers are hourly rates that Adzuna has mistaken for a year's pay.
  const stated = String(raw.salary_is_predicted ?? "0") !== "1";
  const low = stated ? number(raw.salary_min) : null;
  const high = stated ? number(raw.salary_max) : null;
  const min = low ?? high;
  const pay = min !== null && min >= 5000 && min < 1_000_000;
  const time = raw.contract_time;
  const type = raw.contract_type;
  const created = new Date(String(raw.created ?? ""));
  const first = (location ?? "").split(",")[0].trim();
  return {
    ref, title, url, location,
    employer: text(obj(raw.company).display_name) || null,
    summary: excerpt(text(raw.description), 300),
    category: categories[String(obj(raw.category).tag ?? "")] ?? "other",
    hours: time === "full_time" || time === "part_time" ? time : null,
    contract: type === "permanent" ? "permanent" : type === "contract" ? "temporary" : null,
    pay_min: pay ? min : null,
    pay_max: pay && high !== null && high > min && high < 1_000_000 ? high : null,
    on_island: [...area, location ?? ""].some((a) => island.test(a)),
    has_town: first !== "" && !new RegExp(`^${island.source}$`, "i").test(first) && !/^(wales|uk|north wales|gwynedd)$/i.test(first),
    lat: number(raw.latitude),
    lon: number(raw.longitude),
    posted_at: Number.isNaN(created.getTime()) ? null : created.toISOString(),
  };
}

/** One page of results: the jobs in it, how many adverts it held, and how many there are altogether. */
export function parseAdzuna(body: unknown): { jobs: FeedJob[]; size: number; total: number } | null {
  const b = obj(body);
  if (!Array.isArray(b.results)) return null;
  const jobs = b.results.map((r) => toJob(obj(r))).filter((j): j is FeedJob => j !== null);
  return { jobs, size: b.results.length, total: number(b.count) ?? b.results.length };
}

const plain = (v: string | null) => (v ?? "").toLowerCase().replace(/[^\p{L}\p{N}£]+/gu, " ").trim();
const company = (v: string | null) => plain(v).replace(/( (ltd|limited|plc|llp|group|uk))+$/, "");
/** An employer's or agency's own number for the vacancy, such as "Job ID: 3459/2". */
const reference = /\b(?:job|vacancy)?\s*(?:id|ref|reference)(?: (?:no|number))?\b\s*[:#]\s*[a-z]*[-/]?\d/i;
const nearbyKm = 3;

function kmApart(a: FeedJob, b: FeedJob): number {
  if (a.lat === null || a.lon === null || b.lat === null || b.lon === null) return Infinity;
  const rad = Math.PI / 180;
  const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  return Math.hypot(x, (b.lat - a.lat) * rad) * 6371;
}

/**
 * Whether two adverts are for one vacancy: the same title and employer, no disagreement over pay, the same opening
 * words, and either in the same place, close together or quoting a job number. Chains use one text for many towns, so matching words
 * alone aren't enough.
 */
export function sameJob(a: FeedJob, b: FeedJob): boolean {
  if (a.ref === b.ref) return true;
  // The database leaves mainland jobs out, so one of those must never stand in for a job on the island.
  if (a.on_island !== b.on_island || plain(a.title) !== plain(b.title) || company(a.employer) !== company(b.employer)) return false;
  if (a.pay_min !== null && b.pay_min !== null && (a.pay_min !== b.pay_min || a.pay_max !== b.pay_max)) return false;
  const words = plain(a.summary);
  if (words !== plain(b.summary)) return false;
  if (plain(a.location) === plain(b.location)) return true;
  if (!a.employer || words.length < 80) return false;
  return kmApart(a, b) <= nearbyKm || reference.test(a.summary ?? "");
}

/** The same vacancy is often advertised several times. Keeps the first of each, which is the newest. */
export function withoutRepeats(jobs: FeedJob[]): FeedJob[] {
  const kept: FeedJob[] = [];
  for (const job of jobs) if (!kept.some((k) => sameJob(k, job))) kept.push(job);
  return kept;
}

export function adzunaUrl(plan: JobsPlan, page: number, id: string, key: string, base = adzunaApi): string {
  const q = new URLSearchParams({
    app_id: id, app_key: key, results_per_page: String(perPage), where: plan.where, distance: String(plan.distance_km),
    max_days_old: String(plan.max_days), sort_by: "date", "content-type": "application/json",
  });
  return `${base}/${page}?${q}`;
}

export type JobsResult =
  | { status: "ok" | "partial"; jobs: FeedJob[] }
  | { status: "error"; error: string };

/** Reads page after page. "ok" only when every advert was seen, because anything missing is then taken as closed. */
export async function readAdzuna(plan: JobsPlan, get: (page: number) => Promise<{ status: number; body: unknown }>): Promise<JobsResult> {
  const jobs: FeedJob[] = [];
  let seen = 0;
  for (let page = 1; page <= plan.max_pages; page++) {
    let failed: string;
    try {
      const res = await get(page);
      const found = res.status === 200 ? parseAdzuna(res.body) : null;
      if (found) {
        jobs.push(...found.jobs);
        seen += found.size;
        if (found.size === 0 || seen >= found.total) return { status: seen >= found.total ? "ok" : "partial", jobs: withoutRepeats(jobs) };
        continue;
      }
      failed = res.status === 401 || res.status === 403 ? "Adzuna refused the key" : res.status === 429 ? "Adzuna's limit on requests was reached"
        : res.status === 200 ? "Adzuna's answer could not be read" : `Adzuna returned ${res.status}`;
    } catch {
      failed = "Could not reach Adzuna";
    }
    return page === 1 ? { status: "error", error: failed } : { status: "partial", jobs: withoutRepeats(jobs) };
  }
  return { status: "partial", jobs: withoutRepeats(jobs) };
}
