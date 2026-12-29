// Supabase Edge Function: copies the site's discount codes to Stripe after an administrator creates one,
// switches one on or off, or deletes one. Checkout does the same for the business paying, so nothing is lost if this fails.
// Deploy: merged to main (supabase/config.toml). Secrets: STRIPE_SECRET_KEY, ALLOWED_ORIGINS
import Stripe from "npm:stripe@17";
import { createClient } from "npm:@supabase/supabase-js@2";
import { keyProblemError, stripeKeyProblem } from "../_shared/billing.ts";
import { cors, env, json } from "../_shared/http.ts";
import { syncSitePromos } from "../_shared/promos-db.ts";

Deno.serve(async (req) => {
  const headers = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, headers);

  // The database decides who is an administrator with two-factor sign-in: this call refuses anyone else.
  const caller = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
    auth: { persistSession: false }, global: { headers: { Authorization: req.headers.get("authorization") ?? "" } },
  });
  if ((await caller.rpc("admin_repeat_advertisers")).error) return json(403, { error: "not_allowed" }, headers);

  const admin = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  const { data: state } = await admin.from("launch_state").select("environment").eq("id", 1).maybeSingle();
  const problem = stripeKeyProblem(env("STRIPE_SECRET_KEY"), state?.environment);
  if (problem) return json(503, { error: keyProblemError(problem) }, headers);

  try {
    const { ready, waiting, failed } = await syncSitePromos(new Stripe(env("STRIPE_SECRET_KEY")), admin);
    return json(200, { ready: [...ready.keys()], waiting, failed }, headers);
  } catch (err) {
    console.error("Discount codes not copied to Stripe:", (err as Error)?.message ?? err);
    return json(502, { error: "stripe_failed" }, headers);
  }
});
