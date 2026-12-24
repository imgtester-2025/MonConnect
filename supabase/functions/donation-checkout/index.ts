// Supabase Edge Function: starts a card donation to the year's charity. No sign-in needed.
// The payment is made on the charity's own Stripe account (Stripe Connect direct charge), so the
// money never passes through Hello Anglesey. It counts only when donation-webhook hears it was paid.
// Secrets: STRIPE_SECRET_KEY, SITE_URL, ALLOWED_ORIGINS, IP_HASH_SALT
import Stripe from "npm:stripe@17";
import { createClient } from "npm:@supabase/supabase-js@2";
import { keyProblemError, stripeKeyProblem } from "../_shared/billing.ts";
import { donationCheckoutParams, type StartedDonation } from "../_shared/donations.ts";
import { cors, env, json } from "../_shared/http.ts";
import { sha256Hex } from "../_shared/interest.ts";

const refusals: Record<string, number> = { closed: 409, amount: 400, rate_limited: 429 };

Deno.serve(async (req) => {
  const headers = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, headers);

  let body: { amountPence?: unknown; locale?: unknown };
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "invalid_body" }, headers);
  }
  const amount = body?.amountPence;
  if (typeof amount !== "number" || !Number.isInteger(amount) || amount < 1 || amount > 100_000_00) return json(400, { error: "amount" }, headers);

  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  const { data: state } = await db.from("launch_state").select("environment").eq("id", 1).maybeSingle();
  const keyProblem = stripeKeyProblem(env("STRIPE_SECRET_KEY"), state?.environment);
  if (keyProblem) return json(503, { error: keyProblemError(keyProblem) }, headers);

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  const { data: started, error } = await db.rpc("donation_start", {
    p_amount: amount, p_ip_hash: ip ? await sha256Hex(`${env("IP_HASH_SALT")}:${ip}`) : null,
  });
  if (error || !started) {
    console.error("donation_start failed", error?.message);
    return json(500, { error: "failed" }, headers);
  }
  if (started.error) return json(refusals[started.error] ?? 400, { error: started.error }, headers);

  const donation = started as StartedDonation;
  try {
    const session = await new Stripe(env("STRIPE_SECRET_KEY")).checkout.sessions.create(
      donationCheckoutParams(donation, body.locale, env("SITE_URL")), { stripeAccount: donation.account });
    return json(200, { url: session.url }, headers);
  } catch (err) {
    console.error("Stripe refused the donation checkout", String(err));
    return json(502, { error: "failed" }, headers);
  }
});
