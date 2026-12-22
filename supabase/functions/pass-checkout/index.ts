// Supabase Edge Function: starts a one-off Stripe Checkout payment for a Puffin Card order.
// Test keys work only before launch and live keys only once the site is live (launch_state).
// The card is issued only when the signed stripe-webhook event arrives, never on the redirect.
// Secrets: STRIPE_SECRET_KEY (sk_test_… or sk_live_…), SITE_URL, ALLOWED_ORIGINS
import Stripe from "npm:stripe@17";
import { createClient } from "npm:@supabase/supabase-js@2";
import { keyProblemError, stripeKeyProblem } from "../_shared/billing.ts";
import { cors, env, json } from "../_shared/http.ts";
import { passCheckoutParams, uuidPattern } from "../_shared/pass.ts";

Deno.serve(async (req) => {
  const headers = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, headers);

  const admin = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  const { data: auth } = await admin.auth.getUser(jwt);
  if (!auth.user) return json(401, { error: "sign_in_required" }, headers);

  let body: { orderId?: string; locale?: string };
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "invalid_body" }, headers);
  }
  const orderId = String(body.orderId ?? "");
  if (!uuidPattern.test(orderId)) return json(400, { error: "invalid_body" }, headers);

  const { data: state } = await admin.from("launch_state").select("environment").eq("id", 1).maybeSingle();
  const keyProblem = stripeKeyProblem(env("STRIPE_SECRET_KEY"), state?.environment);
  if (keyProblem) return json(503, { error: keyProblemError(keyProblem) }, headers);

  const { data: ctx } = await admin.rpc("pass_checkout_context", { p_order: orderId, p_user: auth.user.id });
  if (!ctx?.billing_enabled) return json(503, { error: "billing_disabled" }, headers);
  const order = ctx.order;
  if (!order) return json(404, { error: "order_not_found" }, headers);
  if (order.status !== "awaiting_payment") return json(409, { error: "already_paid" }, headers);
  if (!(order.amount_pence > 0)) return json(400, { error: "price_unavailable" }, headers);

  const stripe = new Stripe(env("STRIPE_SECRET_KEY"));
  const session = await stripe.checkout.sessions.create({
    ...passCheckoutParams(order, body.locale ?? "en", env("SITE_URL")),
    customer_email: auth.user.email ?? undefined,
  });
  await admin.rpc("pass_set_checkout_session", { p_order: orderId, p_session: session.id });
  return json(200, { url: session.url }, headers);
});
