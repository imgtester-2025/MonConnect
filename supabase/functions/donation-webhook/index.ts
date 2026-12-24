// Supabase Edge Function: the only path that marks a donation as paid or refunded.
// Stripe sends it "events on connected accounts" (the charity's account), which have their own
// signing secret. Nothing about the donor is stored. Every write is safe to repeat.
// Secrets: STRIPE_SECRET_KEY, STRIPE_DONATIONS_WEBHOOK_SECRET (whsec_…)
import Stripe from "npm:stripe@17";
import { createClient } from "npm:@supabase/supabase-js@2";
import { eventRefusal, stripeKeyMode } from "../_shared/billing.ts";
import { accountReady, paidDonation, paymentFigures } from "../_shared/donations.ts";
import { env, json } from "../_shared/http.ts";

const cryptoProvider = Stripe.createSubtleCryptoProvider();

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  const keyMode = stripeKeyMode(env("STRIPE_SECRET_KEY"));
  if (!keyMode || !env("STRIPE_DONATIONS_WEBHOOK_SECRET")) return json(503, { error: "donations_unavailable" });
  const stripe = new Stripe(env("STRIPE_SECRET_KEY"));

  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(
      await req.text(), req.headers.get("stripe-signature") ?? "", env("STRIPE_DONATIONS_WEBHOOK_SECRET"), undefined, cryptoProvider);
  } catch {
    return json(400, { error: "invalid_signature" });
  }
  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  const { data: state, error: stateError } = await db.from("launch_state").select("environment").eq("id", 1).maybeSingle();
  if (stateError) return json(500, { error: "state_unavailable" }); // Stripe retries later.
  const refusal = eventRefusal(event.livemode, keyMode, state?.environment);
  if (refusal) return json(400, { error: refusal });
  const account = event.account;
  if (!account) return json(200, { received: true, ignored: true });

  const refunded = async (payment: unknown, pence: number) => {
    if (typeof payment !== "string") return;
    const { error } = await db.rpc("donation_set_refunded", { p_payment: payment, p_account: account, p_refunded: pence });
    if (error) throw new Error(error.message);
  };

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const s = event.data.object as Stripe.Checkout.Session;
        const donation = paidDonation(s);
        if (!donation || typeof s.payment_intent !== "string") break; // The charity's own sales, not ours.
        const intent = await stripe.paymentIntents.retrieve(
          s.payment_intent, { expand: ["latest_charge.balance_transaction"] }, { stripeAccount: account });
        const figures = paymentFigures(intent.latest_charge);
        if (!figures) throw new Error("Stripe hasn't worked out the fee yet");
        const { data: known, error } = await db.rpc("donation_mark_paid", {
          p_donation: donation, p_account: account, p_livemode: event.livemode, p_payment: intent.id,
          p_amount: figures.amount, p_fee: figures.fee, p_refunded: figures.refunded, p_paid_at: figures.paidAt,
        });
        if (error) throw new Error(error.message);
        if (!known) throw new Error(`Unknown donation ${donation}`);
        break;
      }
      case "charge.refunded": {
        const c = event.data.object as Stripe.Charge;
        await refunded(c.payment_intent, c.amount_refunded);
        break;
      }
      case "charge.dispute.closed": {
        const d = event.data.object as Stripe.Dispute;
        if (d.status === "lost") await refunded(d.payment_intent, d.amount);
        break;
      }
      case "account.updated": {
        const ready = accountReady(event.data.object as Stripe.Account);
        const { error } = await db.from("donation_accounts").update({ ready }).eq("stripe_account_id", account).eq("livemode", event.livemode);
        if (error) throw new Error(error.message);
        break;
      }
      default:
        break;
    }
    return json(200, { received: true });
  } catch (err) {
    console.error("donation event failed", event.id, String(err));
    return json(500, { error: "processing_failed" }); // Stripe retries.
  }
});
