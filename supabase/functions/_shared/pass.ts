// Pure helpers for the Puffin Card Edge Functions, unit tested in tests/unit/pass.test.ts.

export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Where Stripe sends the member back after paying (or giving up). */
export function passReturnUrl(siteUrl: string, locale: string, orderId: string, outcome: "success" | "cancelled"): string {
  const l = locale === "cy" ? "cy" : "en";
  return `${siteUrl.replace(/\/+$/, "")}/${l}/account/puffin-card/?order=${encodeURIComponent(orderId)}&checkout=${outcome}`;
}

/** Stripe Checkout parameters for a one-off card payment. No subscription: a card never renews by itself. */
export function passCheckoutParams(
  order: { id: string; amount_pence: number; name_en: string; name_cy: string },
  locale: string,
  siteUrl: string,
) {
  const name = locale === "cy" ? `Cerdyn Pâl: ${order.name_cy}` : `Puffin Card: ${order.name_en}`;
  return {
    mode: "payment" as const,
    client_reference_id: order.id,
    line_items: [{
      quantity: 1,
      price_data: { currency: "gbp", unit_amount: order.amount_pence, product_data: { name } },
    }],
    metadata: { pass_order_id: order.id },
    payment_intent_data: { metadata: { pass_order_id: order.id } },
    success_url: passReturnUrl(siteUrl, locale, order.id, "success"),
    cancel_url: passReturnUrl(siteUrl, locale, order.id, "cancelled"),
  };
}

/** The pass order a completed Checkout session paid for, or null when it isn't a card payment. */
export function paidPassOrder(session: { metadata?: Record<string, string> | null; payment_status?: string | null; mode?: string | null }) {
  const id = session.metadata?.pass_order_id ?? "";
  if (session.mode !== "payment" || !uuidPattern.test(id)) return null;
  return session.payment_status === "paid" ? id : null;
}
