// Supabase Edge Function: adds a Puffin Card to Google Wallet or Apple Wallet.
// The card is found by its QR token (the same token anyone holding the card can scan), and only
// active, in-date cards are served. Each wallet is off until its feature flag is on and its secrets are set.
//   Google: POST {type:"google", token} -> {url} (a signed "Save to Google Wallet" link)
//     Secrets: GOOGLE_WALLET_ISSUER_ID, GOOGLE_WALLET_SERVICE_ACCOUNT (the JSON key)
//   Apple:  GET ?type=apple&t=<token> -> .pkpass file
//     Secrets: APPLE_PASS_TYPE_ID, APPLE_TEAM_ID, APPLE_PASS_CERT, APPLE_PASS_KEY (PEM),
//              APPLE_PASS_KEY_PASSWORD (optional), APPLE_WWDR_CERT (PEM)
// Shared: SITE_URL, ALLOWED_ORIGINS. Deploy with verify_jwt = false (a wallet app can't send a JWT).
import { createClient } from "npm:@supabase/supabase-js@2";
import { importPKCS8, SignJWT } from "npm:jose@5";
import { cors, env, json } from "../_shared/http.ts";
import { buildPkpass } from "../_shared/apple-pass.ts";
import { googleWalletClaims, type WalletPass } from "../_shared/wallet.ts";

const tokenPattern = /^[a-f0-9]{32}$/;

async function lookup(token: string) {
  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  const { data } = await db.rpc("pass_wallet_data", { p_token: token });
  return data as { google: boolean; apple: boolean; pass: WalletPass | null } | null;
}

async function googleLink(pass: WalletPass): Promise<string | null> {
  const issuerId = env("GOOGLE_WALLET_ISSUER_ID");
  const raw = env("GOOGLE_WALLET_SERVICE_ACCOUNT");
  if (!issuerId || !raw) return null;
  const account = JSON.parse(raw) as { client_email: string; private_key: string };
  const key = await importPKCS8(account.private_key, "RS256");
  const claims = googleWalletClaims(pass, { issuerId, serviceAccountEmail: account.client_email, siteUrl: env("SITE_URL") });
  const jwt = await new SignJWT(claims as unknown as Record<string, unknown>).setProtectedHeader({ alg: "RS256", typ: "JWT" }).setIssuedAt().sign(key);
  return `https://pay.google.com/gp/v/save/${jwt}`;
}

async function applePass(pass: WalletPass): Promise<Uint8Array | null> {
  const keys = {
    passTypeId: env("APPLE_PASS_TYPE_ID"), teamId: env("APPLE_TEAM_ID"), certPem: env("APPLE_PASS_CERT"),
    keyPem: env("APPLE_PASS_KEY"), keyPassword: env("APPLE_PASS_KEY_PASSWORD"), wwdrPem: env("APPLE_WWDR_CERT"),
  };
  if (!keys.passTypeId || !keys.teamId || !keys.certPem || !keys.keyPem || !keys.wwdrPem) return null;
  return await buildPkpass(pass, keys, env("SITE_URL"));
}

Deno.serve(async (req) => {
  const headers = { ...cors(req.headers.get("origin")), "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
  if (req.method === "OPTIONS") return new Response(null, { headers });
  try {
    if (req.method === "GET") {
      const url = new URL(req.url);
      const token = (url.searchParams.get("t") ?? "").toLowerCase();
      if (url.searchParams.get("type") !== "apple" || !tokenPattern.test(token)) return json(400, { error: "invalid_request" }, headers);
      const found = await lookup(token);
      if (!found?.apple) return json(503, { error: "wallet_unavailable" }, headers);
      if (!found.pass) return json(404, { error: "card_not_found" }, headers);
      const file = await applePass(found.pass);
      if (!file) return json(503, { error: "wallet_unavailable" }, headers);
      return new Response(file as unknown as BodyInit, {
        headers: {
          ...headers,
          "Content-Type": "application/vnd.apple.pkpass",
          "Content-Disposition": `attachment; filename="puffin-card.pkpass"`,
          "Cache-Control": "no-store",
        },
      });
    }
    if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, headers);
    let body: { type?: string; token?: string };
    try {
      body = await req.json();
    } catch {
      return json(400, { error: "invalid_body" }, headers);
    }
    const token = String(body.token ?? "").toLowerCase();
    if (body.type !== "google" || !tokenPattern.test(token)) return json(400, { error: "invalid_body" }, headers);
    const found = await lookup(token);
    if (!found?.google) return json(503, { error: "wallet_unavailable" }, headers);
    if (!found.pass) return json(404, { error: "card_not_found" }, headers);
    const link = await googleLink(found.pass);
    if (!link) return json(503, { error: "wallet_unavailable" }, headers);
    return json(200, { url: link }, headers);
  } catch (err) {
    // Never log keys or tokens; the message is enough to see which step failed.
    console.error("pass-wallet failed:", err instanceof Error ? err.message : "unknown");
    return json(500, { error: "wallet_failed" }, headers);
  }
});
