// Supabase Edge Function: the moderation bot's AI check of listings' wording and photos.
//
// Called by the database when a listing is waiting, and every five minutes for anything missed.
// Public (verify_jwt = false) and safe to call at any time: nothing in the request says what to
// check. It takes whatever the database says is waiting, within the monthly limit kept there, and
// the database decides what each answer means. A listing it can't check goes to a person.
// Deploy: merged to main (supabase/config.toml). Secrets: ANTHROPIC_API_KEY, ALLOWED_ORIGINS.
import { Buffer } from "node:buffer";
import Anthropic from "npm:@anthropic-ai/sdk@1";
import { createClient } from "npm:@supabase/supabase-js@2";
import { cors, env, json } from "../_shared/http.ts";
import { describeListing, photoType, readVerdict, systemPrompt, unreadable, verdictSchema, type ModerationListing, type Verdict } from "../_shared/moderation.ts";

const batch = 5;

interface Checked {
  verdict: Verdict;
  input: number;
  output: number;
}

Deno.serve(async (req) => {
  const headers = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, headers);
  const configured = env("ANTHROPIC_API_KEY") !== "";
  const body = (await req.json().catch(() => ({}))) as { action?: string };
  // Admin → Moderation bot asks this before the check can be turned on.
  if (body.action === "status") return json(200, { configured }, headers);
  if (!configured) return json(503, { error: "not_configured" }, headers);

  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  const claude = new Anthropic({ apiKey: env("ANTHROPIC_API_KEY"), timeout: 60_000, maxRetries: 1 });

  async function check(listing: ModerationListing, model: string): Promise<Checked> {
    const photos = await Promise.all(listing.photos.map(async ({ path }) => {
      const { data, error } = await db.storage.from("listing-images").download(path);
      if (error || !data) throw new Error("photo could not be read");
      return {
        type: "image" as const,
        source: { type: "base64" as const, media_type: photoType(path), data: Buffer.from(await data.arrayBuffer()).toString("base64") },
      };
    }));
    const res = await claude.beta.messages.create({
      model,
      max_tokens: 4000,
      system: systemPrompt,
      output_config: { effort: "low", format: { type: "json_schema", schema: verdictSchema } },
      messages: [{ role: "user", content: [...photos, { type: "text", text: describeListing(listing) }] }],
      // If this model declines to read something, another is asked in the same call. Haiku has no fallback.
      ...(model.includes("haiku") ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }),
    });
    const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    return {
      verdict: (res.stop_reason === "end_turn" ? readVerdict(text) : null) ?? unreadable,
      input: res.usage.input_tokens,
      output: res.usage.output_tokens,
    };
  }

  const { data, error } = await db.rpc("moderation_ai_claim", { p_limit: batch });
  if (error) return json(500, { error: "claim_failed" }, headers);
  const { model, listings } = data as { model: string; listings: ModerationListing[] };
  const done = await Promise.all(listings.map(async (listing) => {
    try {
      const { verdict, input, output } = await check(listing, model);
      const saved = await db.rpc("moderation_ai_save", { p_listing: listing.id, p_hash: listing.hash, p_verdict: verdict, p_input: input, p_output: output });
      if (saved.error) throw saved.error;
      return true;
    } catch (err) {
      // Left claimed: tried again in a few minutes, and given to a person after three tries.
      console.error("moderation check failed", listing.id, err instanceof Anthropic.APIError ? `API ${err.status}` : err instanceof Error ? err.message : err);
      return false;
    }
  }));
  return json(200, { checked: done.filter(Boolean).length, failed: done.filter((ok) => !ok).length }, headers);
});
