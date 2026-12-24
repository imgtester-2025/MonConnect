import { describe, expect, it } from "vitest";
import { afterFee, poundsToPence } from "@/lib/donations";
import { accountReady, charityAccountParams, donationCheckoutParams, paidDonation, paymentFigures, setupPageUrl } from "../../supabase/functions/_shared/donations";

const id = "0b0e8c1e-1111-4222-8333-444455556666";
const started = { id, amount_pence: 1000, account: "acct_1", livemode: false, name_en: "Test Charity", name_cy: "Elusen Brawf", registered_number: "1234567" };

describe("donations", () => {
  it("asks Stripe for one donation, naming the charity in the donor's language", () => {
    const p = donationCheckoutParams(started, "cy", "https://example.org/site/", 0);
    expect(p.line_items[0].price_data).toMatchObject({ currency: "gbp", unit_amount: 1000, product_data: { name: "Rhodd i Elusen Brawf" } });
    expect(p.custom_text.submit.message).toContain("1234567");
    expect(p.success_url).toBe("https://example.org/site/cy/donate/?donation=thanks");
    expect(p.expires_at).toBe(31 * 60);
    expect(p.metadata.donation_id).toBe(id);
    expect(donationCheckoutParams(started, "xx", "https://example.org").cancel_url).toBe("https://example.org/en/donate/?donation=cancelled");
  });
  it("counts only paid donations of ours", () => {
    const s = { mode: "payment", payment_status: "paid", metadata: { donation_id: id } };
    expect(paidDonation(s)).toBe(id);
    expect(paidDonation({ ...s, payment_status: "unpaid" })).toBeNull();
    expect(paidDonation({ ...s, metadata: {} })).toBeNull();
  });
  it("reads the fee and refunds, and waits when the fee isn't known", () => {
    expect(paymentFigures({ amount: 1000, amount_refunded: 0, created: 0, balance_transaction: { fee: 35 } }))
      .toEqual({ amount: 1000, fee: 35, refunded: 0, paidAt: "1970-01-01T00:00:00.000Z" });
    expect(paymentFigures({ amount: 1000, balance_transaction: null })).toBeNull();
    expect(paymentFigures("ch_1")).toBeNull();
  });
  it("sets the charity up with its own account", () => {
    expect(charityAccountParams({ name_en: "Test Charity", website: null, registered_number: "1" }).business_profile).toEqual({ name: "Test Charity" });
    expect(accountReady({ charges_enabled: true, details_submitted: true })).toBe(true);
    expect(accountReady({ charges_enabled: false, details_submitted: true })).toBe(false);
    expect(setupPageUrl("https://example.org/", "cy", "abc")).toBe("https://example.org/cy/donate/setup/?k=abc");
  });
  it("reads amounts and works out the usual fee", () => {
    expect(["10", "£12.50", " 3.5 ", "0", "1,000", "ten", "1.234"].map(poundsToPence)).toEqual([1000, 1250, 350, 0, null, null, null]);
    expect(afterFee(1000, { fee_percent: 1.5, fee_fixed_pence: 20 })).toBe(965);
  });
});
