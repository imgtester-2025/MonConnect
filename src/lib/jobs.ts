import { welshMonths } from "@/lib/long-day";
import type { CommunityBrief, EventModeration } from "@/lib/events";
import { localDay } from "@/lib/events";
import { format, type Dictionary, type Locale } from "@/lib/i18n";

export const jobCategories = ["care", "hospitality", "retail", "education", "trades", "driving", "office", "engineering", "cleaning", "land_sea", "creative", "other"] as const;
export type JobCategory = (typeof jobCategories)[number];
export const jobHours = ["full_time", "part_time", "flexible"] as const;
export type JobHours = (typeof jobHours)[number];
export const jobContracts = ["permanent", "temporary", "seasonal", "apprenticeship"] as const;
export type JobContract = (typeof jobContracts)[number];
export const welshLevels = ["essential", "desirable", "not_needed"] as const;
export type WelshLevel = (typeof welshLevels)[number];
export const payPeriods = ["hour", "day", "week", "month", "year"] as const;
export type PayPeriod = (typeof payPeriods)[number];

export interface JobCard {
  id: string;
  source: "member" | "adzuna";
  title: string;
  employer: string | null;
  category: JobCategory;
  hours: JobHours | null;
  contract: JobContract | null;
  pay_min: number | null;
  pay_max: number | null;
  pay_period: PayPeriod | null;
  pay_note: string | null;
  welsh: WelshLevel | null;
  location_text: string | null;
  community: CommunityBrief | null;
  posted_at: string;
  closes_on: string | null;
  summary: string | null;
  /** Where an Adzuna job opens. Null for jobs posted here, which have their own page. */
  url: string | null;
  origin: "genuine" | "demo";
}

export interface JobDetail extends Omit<JobCard, "summary" | "url"> {
  description: string;
  apply_url: string | null;
  apply_email: string | null;
  apply_phone: string | null;
  moderation: EventModeration;
  moderation_note: string | null;
  live: boolean;
  mine: boolean;
}

export interface JobsPage {
  open: boolean;
  posting: boolean;
  more: boolean;
  jobs: JobCard[];
}

/** "£13 an hour", "£25,000 to £28,000 a year", or null when no pay is given. */
export function payText(job: Pick<JobCard, "pay_min" | "pay_max" | "pay_period">, t: Dictionary): string | null {
  if (job.pay_min === null || !job.pay_period) return null;
  const pounds = (n: number) =>
    `£${new Intl.NumberFormat("en-GB", Number.isInteger(n) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;
  const period = t.jobs.periods[job.pay_period];
  return job.pay_max !== null && job.pay_max > job.pay_min
    ? format(t.jobs.pay.range, { from: pounds(job.pay_min), to: pounds(job.pay_max), period })
    : format(t.jobs.pay.one, { from: pounds(job.pay_min), period });
}

/** Today's date in the UK, the day jobs open and close by. */
export const ukToday = (now = new Date()) => localDay(now.toISOString());

export function addDays(day: string, days: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function closesText(closesOn: string | null, t: Dictionary, locale: Locale, today = ukToday()): string | null {
  if (!closesOn) return null;
  if (closesOn === today) return t.jobs.closesToday;
  const day = new Date(`${closesOn}T12:00:00Z`);
  // Not every browser knows the Welsh month names.
  const date = locale === "cy"
    ? `${day.getUTCDate()} ${welshMonths[day.getUTCMonth()]}`
    : new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "long" }).format(day);
  return format(t.jobs.closes, { date });
}

/** What to call a member's own job: "Closed" once its date has passed, whatever was decided before. */
export function jobState(job: { moderation: EventModeration; closes_on: string | null }, today = ukToday()): EventModeration | "ended" {
  return job.moderation === "published" && job.closes_on !== null && job.closes_on < today ? "ended" : job.moderation;
}

export const scamAdvice = "https://www.gov.uk/government/news/new-year-jobseekers-urged-to-watch-out-for-7-signs-of-job-scams";

/** Job sites that can't be read automatically, so they're linked instead. */
export const jobSites = [
  { key: "findajob", url: { en: "https://findajob.dwp.gov.uk/search?loc=86519", cy: "https://findajob.dwp.gov.uk/search?loc=86519" } },
  {
    key: "council",
    url: {
      en: "https://www.anglesey.gov.wales/en/Council/Jobs-careers-and-training/Current-job-vacancies.aspx",
      cy: "https://www.ynysmon.llyw.cymru/cy/Cyngor/Swyddi-gyrfaoedd-a-hyfforddiant/Swyddi-gwag-presennol.aspx",
    },
  },
  { key: "nhs", url: { en: "https://www.jobs.nhs.uk/", cy: "https://www.jobs.nhs.uk/" } },
  { key: "careers", url: { en: "https://careerswales.gov.wales/getting-a-job/job-websites", cy: "https://gyrfacymru.llyw.cymru/cael-swydd/gwefannau-swyddi" } },
] as const;

export interface JobDraft {
  title: string;
  employer: string;
  description: string;
  category: JobCategory;
  hours: JobHours | "";
  contract: JobContract | "";
  welsh: WelshLevel | "";
  pay_min: string;
  pay_max: string;
  pay_period: PayPeriod;
  pay_note: string;
  location_text: string;
  community: string;
  apply_url: string;
  apply_email: string;
  apply_phone: string;
  closes_on: string;
}

/** The database's own checks, so that people see problems before sending, in their language. */
export function jobProblems(d: JobDraft, t: Dictionary, maxDays: number, today = ukToday()): string[] {
  const p = t.jobs.form.problems;
  const out: string[] = [];
  if (d.title.trim().length < 3) out.push(p.title);
  if (d.employer.trim().length < 2) out.push(p.employer);
  if (d.description.trim().length < 20) out.push(p.description);
  const [from, to] = [d.pay_min.trim(), d.pay_max.trim()];
  const money = (v: string) => /^\d{1,8}(\.\d{1,2})?$/.test(v) && Number(v) > 0;
  if ((from && !money(from)) || (to && (!money(to) || !from || Number(to) < Number(from)))) out.push(p.pay);
  const [url, email, phone] = [d.apply_url.trim(), d.apply_email.trim(), d.apply_phone.trim()];
  if (!url && !email && !phone) out.push(p.apply);
  if (url && !/^https:\/\/[^\s<>"]+$/i.test(url)) out.push(p.url);
  if (email && !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email)) out.push(p.email);
  if (phone && !/^[0-9+() ]{6,25}$/.test(phone)) out.push(p.phone);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.closes_on) || d.closes_on < today || d.closes_on > addDays(today, maxDays)) out.push(format(p.closes, { days: maxDays }));
  return out;
}
