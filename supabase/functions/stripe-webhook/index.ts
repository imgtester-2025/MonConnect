// Supabase Edge Function: the only path that changes paid entitlements (spec §6.1).
// Verifies Stripe's signature, records each event once, and applies subscription state
// in order. Deploy with --no-verify-jwt (Stripe signs requests instead).
// Secrets: STRIPE_SECRET_KEY (sk_test_… or sk_live_…), STRIPE_WEBHOOK_SECRET (whsec_…)
import Stripe from "npm:stripe@17";
import { createClient } from "npm:@supabase/supabase-js@2";
import { eventRefusal, invoiceStatus, promoRedemptions, stripeKeyMode, subscriptionArgs, type StripeSubscriptionLike } from "../_shared/billing.ts";
import { env, json } from "../_shared/http.ts";
import { paidPassOrder } from "../_shared/pass.ts";

const cryptoProvider = Stripe.createSubtleCryptoProvider();

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  const keyMode = stripeKeyMode(env("STRIPE_SECRET_KEY"));
  if (!keyMode || !env("STRIPE_WEBHOOK_SECRET")) {
    return json(503, { error: "billing_unavailable" });
  }
  const stripe = new Stripe(env("STRIPE_SECRET_KEY"));
  const signature = req.headers.get("stripe-signature") ?? "";
  const raw = await req.text();

  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(raw, signature, env("STRIPE_WEBHOOK_SECRET"), undefined, cryptoProvider);
  } catch {
    return json(400, { error: "invalid_signature" });
  }
  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  const { data: state, error: stateError } = await db.from("launch_state").select("environment").eq("id", 1).maybeSingle();
  if (stateError) return json(500, { error: "state_unavailable" }); // Stripe retries later.
  const refusal = eventRefusal(event.livemode, keyMode, state?.environment);
  if (refusal) return json(400, { error: refusal });

  // Test payments are never reported as revenue, so each payment records which kind it was.
  const markMode = async (payment: string) => {
    const { error } = await db.from("payments").update({ livemode: event.livemode }).eq("stripe_invoice_id", payment);
    if (error) throw new Error(error.message);
  };

  const { data: shouldProcess, error: recordError } = await db.rpc("billing_record_event", {
    p_event_id: event.id,
    p_type: event.type,
    p_created: new Date(event.created * 1000).toISOString(),
    p_payload: event,
  });
  if (recordError) return json(500, { error: "record_failed" });
  if (!shouldProcess) return json(200, { received: true, duplicate: true });

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const s = event.data.object as Stripe.Checkout.Session;
        // A Puffin Card payment issues the card; everything else is a business plan.
        const passOrder = paidPassOrder(s);
        if (passOrder) {
          const { error } = await db.rpc("pass_mark_paid", { p_order: passOrder, p_session: s.id, p_amount: s.amount_total ?? 0 });
          if (error) throw new Error(error.message);
          await markMode(s.id);
          break;
        }
        if (s.mode === "payment") break;
        if (s.client_reference_id && typeof s.customer === "string") {
          await db.rpc("billing_set_customer", { p_org: s.client_reference_id, p_customer: s.customer });
        }
        for (const promo of promoRedemptions(s as unknown as Parameters<typeof promoRedemptions>[0])) {
          const { error } = await db.rpc("billing_record_promo_redemption", { p_promotion: promo });
          if (error) throw new Error(error.message);
        }
        break;
      }
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const mapped = subscriptionArgs(event.data.object as unknown as StripeSubscriptionLike, event.created);
        if (!mapped.ok) throw new Error(mapped.error);
        const { error } = await db.rpc("billing_apply_subscription", mapped.args);
        if (error) throw new Error(error.message);
        break;
      }
      case "invoice.paid":
      case "invoice.payment_failed": {
        const inv = event.data.object as Stripe.Invoice & { subscription?: string | null };
        const sub = typeof inv.subscription === "string" ? inv.subscription
          : (inv as unknown as { parent?: { subscription_details?: { subscription?: string } } }).parent?.subscription_details?.subscription ?? null;
        const { error } = await db.rpc("billing_record_invoice", {
          p_invoice: inv.id,
          p_subscription: sub,
          p_amount: inv.amount_paid || inv.amount_due,
          p_status: invoiceStatus(event.type, inv.status),
          p_paid_at: inv.status === "paid" ? new Date().toISOString() : null,
        });
        if (error) throw new Error(error.message);
        await markMode(inv.id!);
        break;
      }
      default:
        break;
    }
    await db.rpc("billing_mark_event", { p_event_id: event.id });
    return json(200, { received: true });
  } catch (err) {
    // Left unprocessed so Stripe's retry is handled; the error is kept for administrators.
    await db.from("billing_events").update({ error: String(err) }).eq("stripe_event_id", event.id);
    return json(500, { error: "processing_failed" });
  }
});
