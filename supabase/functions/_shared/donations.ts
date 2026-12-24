// Pure helpers for the donation Edge Functions, unit tested in tests/unit/donations.test.ts.
import { uuidPattern } from "./pass.ts";

const site = (siteUrl: string) => siteUrl.replace(/\/+$/, "");
const lang = (locale: unknown) => (locale === "cy" ? "cy" : "en");

export interface StartedDonation {
  id: string;
  amount_pence: number;
  account: string;
  livemode: boolean;
  name_en: string;
  name_cy: string;
  registered_number: string;
}

/** Stripe Checkout for one donation. Created on the charity's own account, so the charity is paid directly. */
export function donationCheckoutParams(d: StartedDonation, locale: unknown, siteUrl: string, now = Date.now()) {
  const l = lang(locale);
  const name = l === "cy" ? d.name_cy : d.name_en;
  const page = `${site(siteUrl)}/${l}/donate/`;
  return {
    mode: "payment" as const,
    submit_type: "donate" as const,
    payment_method_types: ["card" as const],
    client_reference_id: d.id,
    line_items: [{
      quantity: 1,
      price_data: { currency: "gbp", unit_amount: d.amount_pence, product_data: { name: l === "cy" ? `Rhodd i ${name}` : `Donation to ${name}` } },
    }],
    custom_text: {
      submit: {
        message: l === "cy" ? `Telir eich rhodd yn uniongyrchol i ${name}, rhif elusen ${d.registered_number}.`
          : `Your donation is paid directly to ${name}, charity number ${d.registered_number}.`,
      },
    },
    metadata: { donation_id: d.id },
    // Captured at once, so Stripe's fee is known when the payment is confirmed.
    payment_intent_data: { capture_method: "automatic" as const, metadata: { donation_id: d.id } },
    // Stripe's shortest is 30 minutes. A payment page left open overnight can't be used later.
    expires_at: Math.floor(now / 1000) + 31 * 60,
    success_url: `${page}?donation=thanks`,
    cancel_url: `${page}?donation=cancelled`,
  };
}

/** The donation a completed Checkout session paid for, or null when it isn't one of ours. */
export function paidDonation(s: { mode?: string | null; payment_status?: string | null; metadata?: Record<string, string> | null }) {
  const id = s.metadata?.donation_id ?? "";
  return s.mode === "payment" && s.payment_status === "paid" && uuidPattern.test(id) ? id : null;
}

/** What Stripe says about the money: the charge, its fee and anything already given back. */
export function paymentFigures(charge: unknown) {
  const c = charge as { amount?: number; amount_refunded?: number; created?: number; balance_transaction?: { fee?: number } | string | null } | string | null | undefined;
  if (!c || typeof c === "string" || !c.amount) return null;
  const fee = c.balance_transaction && typeof c.balance_transaction !== "string" ? c.balance_transaction.fee : undefined;
  if (typeof fee !== "number") return null;
  return { amount: c.amount, fee, refunded: c.amount_refunded ?? 0, paidAt: new Date((c.created ?? 0) * 1000).toISOString() };
}

/** Standard account: the charity has its own Stripe sign-in, holds its own money and pays the card fees. */
export function charityAccountParams(ch: { name_en: string; website: string | null; registered_number: string }) {
  return {
    type: "standard" as const,
    country: "GB",
    business_type: "non_profit" as const,
    business_profile: { name: ch.name_en, ...(ch.website ? { url: ch.website } : {}) },
    metadata: { charity_number: ch.registered_number },
  };
}

/** The charity's private set-up page. Stripe's own links last only minutes, so this page asks for a new one each time. */
export function setupPageUrl(siteUrl: string, locale: unknown, token: string) {
  return `${site(siteUrl)}/${lang(locale)}/donate/setup/?k=${token}`;
}

export const setupTokenPattern = /^[0-9a-f]{64}$/;

export const accountReady = (a: { charges_enabled?: boolean | null; details_submitted?: boolean | null }) =>
  Boolean(a.charges_enabled && a.details_submitted);
