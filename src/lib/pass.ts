import type { Locale } from "@/lib/i18n";

export interface PassCategory { code: string; name_en: string; name_cy: string; description_en: string; description_cy: string }
export interface PassOption {
  code: string; name_en: string; name_cy: string; description_en: string; description_cy: string;
  categories: string[]; amount_pence: number | null;
}
export interface PassDesignRow { code: string; name_en: string; name_cy: string }
export type OrderingMode = "checkout" | "closed";
export type CardKind = "visitor" | "resident";
export interface ResidentCardState {
  /** payments_off: there is a fee, but payments are switched off, so nobody can apply. */
  state: "open" | "closed" | "payments_off";
  fee_pence: number;
  plastic_fee_pence: number;
  postcodes: string[];
  renewal_days: number;
  letter: boolean;
  place_en: string | null;
  place_cy: string | null;
}
export interface PassCatalogue {
  categories: PassCategory[];
  options: PassOption[];
  designs: PassDesignRow[];
  valid_months: number;
  ordering: OrderingMode;
  /** Whether the visitor card is offered at all, and whether any card payment can be taken. */
  visitor: boolean;
  payments: boolean;
  resident: ResidentCardState;
  wallet_google: boolean;
  wallet_apple: boolean;
}
export interface PassOfferRow { id: string; category: string; title: string; details: string | null; business: string; slug: string | null; origin: string }

export type PassOrderStatus = "awaiting_payment" | "paid" | "printing" | "posted" | "cancel_requested" | "cancelled" | "refunded";
export const passOrderStatuses: PassOrderStatus[] = ["awaiting_payment", "paid", "printing", "posted", "cancel_requested", "cancelled", "refunded"];

export function localName(row: { name_en: string; name_cy: string }, locale: Locale): string {
  return locale === "cy" ? row.name_cy : row.name_en;
}

export function formatPrice(pence: number, locale: Locale): string {
  return new Intl.NumberFormat(locale === "cy" ? ["cy-GB", "en-GB"] : "en-GB", {
    style: "currency", currency: "GBP", minimumFractionDigits: pence % 100 === 0 ? 0 : 2,
  }).format(pence / 100);
}

/** "Dec 2027" style month and year, for the card face. */
export function monthYear(date: string, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === "cy" ? ["cy-GB", "en-GB"] : "en-GB", { month: "short", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${date}T00:00:00Z`));
}

const welshMonths = ["Ionawr", "Chwefror", "Mawrth", "Ebrill", "Mai", "Mehefin", "Gorffennaf", "Awst", "Medi", "Hydref", "Tachwedd", "Rhagfyr"];

/** "23 December 2026". Many browsers have no Welsh month names and would show English, so ours are built in. */
export function longDate(date: string, locale: Locale): string {
  const d = new Date(`${date}T00:00:00Z`);
  if (locale === "cy") return `${d.getUTCDate()} ${welshMonths[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" }).format(d);
}

export function categoryList(codes: string[], categories: PassCategory[], locale: Locale): string {
  return codes.map((c) => {
    const found = categories.find((k) => k.code === c);
    return found ? localName(found, locale) : c;
  }).join(locale === "cy" ? ", " : ", ");
}

/** Mirrors app.normalise_postcode and the database check, so the form can explain problems early. */
export function normalisePostcode(input: string): string {
  const compact = input.replace(/\s/g, "").toUpperCase();
  return compact.length > 3 ? `${compact.slice(0, -3)} ${compact.slice(-3)}` : compact;
}
export function isUkPostcode(input: string): boolean {
  return /^[A-Z]{1,2}[0-9][A-Z0-9]? [0-9][A-Z]{2}$/.test(normalisePostcode(input));
}
/** Whether a postcode is in one of the areas ("LL77") that can apply for a resident card. */
export function isResidentPostcode(input: string, areas: string[]): boolean {
  return isUkPostcode(input) && areas.includes(normalisePostcode(input).split(" ")[0]);
}
/** What a resident pays, mirroring app.resident_fee: plastic is free for anyone without a smartphone. */
export function residentFee(card: Pick<ResidentCardState, "fee_pence" | "plastic_fee_pence">, plastic: boolean, noSmartphone: boolean): number {
  return card.fee_pence + (plastic && !noSmartphone ? card.plastic_fee_pence : 0);
}
/** "2.50" to 250; an empty box is 0; null when it isn't a price. */
export function poundsToPence(input: string): number | null {
  const v = input.trim();
  if (v === "") return 0;
  return /^\d{1,3}(\.\d{1,2})?$/.test(v) ? Math.round(Number(v) * 100) : null;
}
export function isCardName(input: string): boolean {
  const n = input.trim().length;
  return n >= 2 && n <= 26;
}

/** Whether a card can be used today (dates are inclusive, as in pass_verify). */
export function passState(pass: { status: string; valid_from: string; valid_until: string }, today: string = new Date().toISOString().slice(0, 10)): "active" | "expired" | "cancelled" {
  if (pass.status !== "active") return "cancelled";
  return today >= pass.valid_from && today <= pass.valid_until ? "active" : "expired";
}

/** Whether a resident card is close enough to its end date to renew. */
export function canRenew(validUntil: string, renewalDays: number, today: string = new Date().toISOString().slice(0, 10)): boolean {
  return Date.parse(`${validUntil}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`) <= renewalDays * 86_400_000;
}

/** Address of the public check page a card's QR code opens. */
export function verifyUrl(siteUrl: string, token: string, locale: Locale = "en"): string {
  return `${siteUrl.replace(/\/+$/, "")}/${locale}/pass/?t=${encodeURIComponent(token)}`;
}

/** Printed cards open the check page in Welsh for the Welsh-first design, otherwise in English. */
export function printLocale(design: string): Locale {
  return design === "cymraeg" ? "cy" : "en";
}

function csvCell(value: unknown): string {
  const s = value === null || value === undefined ? "" : String(value);
  // Spreadsheet programs run cells that start with these as formulas.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export interface PrintRow {
  card_number: string | null; name_on_card: string; design_code: string; valid_until: string | null;
  verify_token: string | null; address_line1: string | null; address_line2: string | null; town: string | null; postcode: string | null;
}

/** A CSV a print company can use for variable-data printing and posting. */
export function printCsv(rows: PrintRow[], siteUrl: string): string {
  const header = ["card_number", "name_on_card", "design", "valid_until", "qr_url", "address_line1", "address_line2", "town", "postcode"];
  const lines = rows.map((r) => [
    r.card_number, r.name_on_card, r.design_code, r.valid_until, r.verify_token ? verifyUrl(siteUrl, r.verify_token, printLocale(r.design_code)) : "",
    r.address_line1, r.address_line2, r.town, r.postcode,
  ].map(csvCell).join(","));
  return [header.join(","), ...lines].join("\r\n") + "\r\n";
}

/** Where a device keeps its business scanner link, so the check page can show that business's offer. */
export const SCANNER_STORAGE_KEY = "mc-pass-scanner";

const hex32 = /^[a-f0-9]{32}$/;
export function isPassToken(value: string | null | undefined): value is string {
  return !!value && hex32.test(value);
}

/** The card token from a scanned QR code (a check-page address), or null if it isn't a Puffin Card. */
export function tokenFromQr(text: string): string | null {
  try {
    const url = new URL(text.trim());
    const t = (url.searchParams.get("t") ?? "").toLowerCase();
    return /\/pass\/?$/.test(url.pathname) && isPassToken(t) ? t : null;
  } catch {
    return null;
  }
}

export function scannerUrl(siteUrl: string, locale: Locale, scanner: string): string {
  return `${siteUrl.replace(/\/+$/, "")}/${locale}/pass/scan/?s=${encodeURIComponent(scanner)}`;
}
