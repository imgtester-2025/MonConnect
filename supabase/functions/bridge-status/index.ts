// Supabase Edge Function: restrictions on the Britannia Bridge and incidents on
// the island's trunk roads, for the home and travel pages.
// Public (verify_jwt = false). Reads Traffic Wales's open incident feeds in English and Welsh, which
// they update every five minutes (traffic.wales/developers: no registration, Traffic Wales credited).
// One answer is shared by every visitor for three minutes. If the feed fails, the last answer is used
// for up to 15 minutes with its own time; after that it says so rather than implying the bridge is clear.
// Deploy: merged to main (supabase/config.toml). Secrets: ALLOWED_ORIGINS.
import { bridgeFeeds, type BridgeStatus, islandAlerts, unavailableBridge } from "../_shared/bridge.ts";
import { cors, json } from "../_shared/http.ts";

const keepMs = 3 * 60_000;
const retryMs = 30_000;
const staleMs = 15 * 60_000;
let good: { at: number; answer: BridgeStatus } | null = null;
let failedAt = 0;
let asking: Promise<void> | null = null;

async function read(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { Accept: "application/rss+xml, application/xml;q=0.9", "User-Agent": "MonConnect-bridge/1.0" },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`${new URL(url).host} returned ${res.status}`);
  return await res.text();
}

async function ask(): Promise<void> {
  try {
    const [en, cy] = await Promise.all([
      read(bridgeFeeds.en),
      read(bridgeFeeds.cy).catch((err) => {
        console.error("bridge-status (Welsh)", err instanceof Error ? err.message : "error");
        return null;
      }),
    ]);
    const at = Date.now();
    good = { at, answer: { status: "live", checked_at: new Date(at).toISOString(), ...islandAlerts(en, cy, at) } };
  } catch (err) {
    failedAt = Date.now();
    console.error("bridge-status", err instanceof Error ? err.message : "error");
  }
}

Deno.serve(async (req) => {
  const headers = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, headers);
  const now = Date.now();
  if ((!good || now - good.at > keepMs) && now - failedAt > retryMs) {
    asking ??= ask().finally(() => (asking = null));
    await asking;
  }
  return json(200, good && Date.now() - good.at < staleMs ? good.answer : unavailableBridge(), headers);
});
