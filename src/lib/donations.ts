export interface DonationCharity {
  year: number;
  name_en: string;
  name_cy: string;
  registered_number: string;
  website: string | null;
  description_en: string | null;
  description_cy: string | null;
}

/** One year's public account. Figures are completed, real donations only. */
export interface DonationYear {
  year: number;
  name_en: string;
  name_cy: string;
  donations: number;
  given_pence: number;
  refunded_pence: number;
  fee_pence: number;
  charity_pence: number;
}

/** What donation_page() returns. No charity means donations are closed. */
export interface DonationPage {
  environment: "demo" | "live";
  charity: DonationCharity | null;
  min_pence: number;
  max_pence: number;
  suggested_pence: number[];
  fee_percent: number;
  fee_fixed_pence: number;
  years: DonationYear[];
}

/** "12.50" or "£12.50" in pence, or null when it isn't an amount of money. */
export function poundsToPence(text: string): number | null {
  const v = text.trim().replace(/^£\s*/, "");
  return /^\d{1,7}(\.\d{1,2})?$/.test(v) ? Math.round(Number(v) * 100) : null;
}

/** About how much reaches the charity after the usual card fee. The account shows the real fees. */
export function afterFee(pence: number, page: Pick<DonationPage, "fee_percent" | "fee_fixed_pence">): number {
  return Math.max(0, pence - Math.round((pence * page.fee_percent) / 100) - page.fee_fixed_pence);
}

export const charityName = (c: { name_en: string; name_cy: string }, locale: string) => (locale === "cy" ? c.name_cy : c.name_en);
