// Supabase Edge Function: looks for online table booking on the websites of Eat & Drink places.
//
// Two ways in, both checked by the database rather than here:
//   * Automatic runs: pg_cron calls this function with the x-booking-secret header.
//   * "Check now" in Admin → Eat, drink and visit: runs with the administrator's own token.
// It reads only each business's own website, a few pages at a time, follows its robots.txt and
// never opens the booking services themselves. The database decides what is shown.
// Deploy: merged to main (supabase/config.toml, verify_jwt = false because pg_cron has no user
// token). Secrets: ALLOWED_ORIGINS
import { createClient } from "npm:@supabase/supabase-js@2";
import { botName, checkPlace, isPublicAddress, robotsAllow, type BookingPlace, type Page } from "../_shared/bookings.ts";
import { cors, env, json } from "../_shared/http.ts";

const userAgent = `${botName}-bookings/1.0 (checks for a table booking page)`;
const maxBytes = 3 * 1024 * 1024;
const timeoutMs = 12000;
const atOnce = 4;

async function readText(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > maxBytes) {
      await reader.cancel();
      break;
    }
    parts.push(value);
  }
  return new TextDecoder().decode(await new Blob(parts as BlobPart[]).arrayBuffer());
}

/** Follows redirects one at a time, so that every address on the way is checked. */
async function open(url: string, accept: string, allowed: (u: URL) => Promise<boolean>): Promise<{ res: Response; url: string } | "blocked" | null> {
  let at = url;
  for (let hop = 0; hop < 5; hop++) {
    if (!isPublicAddress(at)) return null;
    if (!(await allowed(new URL(at)))) return "blocked";
    const res = await fetch(at, { headers: { "User-Agent": userAgent, Accept: accept }, redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
    const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (!next) return { res, url: at };
    await res.body?.cancel();
    at = new URL(next, at).toString();
  }
  return null;
}

function reader() {
  const robots = new Map<string, Promise<string | null>>();
  // No robots.txt means everything may be read; one that can't be reached means nothing may.
  const rules = (origin: string) => {
    if (!robots.has(origin)) {
      robots.set(origin, (async () => {
        try {
          const got = await open(`${origin}/robots.txt`, "text/plain", () => Promise.resolve(true));
          if (!got || got === "blocked") return null;
          if (got.res.ok) return await readText(got.res);
          await got.res.body?.cancel();
          return got.res.status >= 400 && got.res.status < 500 ? "" : null;
        } catch {
          return null;
        }
      })());
    }
    return robots.get(origin)!;
  };
  return async (url: string): Promise<Page> => {
    let robotsDown = false;
    try {
      const got = await open(url, "text/html", async (u) => {
        const text = await rules(u.origin);
        if (text === null) robotsDown = true;
        return text !== null && robotsAllow(text, u.pathname + u.search);
      });
      if (got === "blocked") return { status: robotsDown ? "unreachable" : "blocked" };
      if (!got) return { status: "unreachable" };
      if (got.res.status === 401 || got.res.status === 403) {
        await got.res.body?.cancel();
        return { status: "blocked" };
      }
      if (!got.res.ok || !/html/i.test(got.res.headers.get("content-type") ?? "html")) {
        await got.res.body?.cancel();
        return { status: "unreachable" };
      }
      return { status: "ok", url: got.url, html: await readText(got.res) };
    } catch {
      return { status: "unreachable" };
    }
  };
}

Deno.serve(async (req) => {
  const headers = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, headers);

  const secret = req.headers.get("x-booking-secret");
  const authorization = req.headers.get("authorization") ?? "";
  if (!secret && !authorization.startsWith("Bearer ")) return json(401, { error: "sign_in_required" }, headers);
  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
    auth: { persistSession: false },
    global: { headers: secret ? {} : { Authorization: authorization } },
  });

  let body: { place?: string } = {};
  try {
    body = await req.json();
  } catch {
    // An empty body means "whatever is due".
  }
  const { data, error } = await db.rpc("bookings_due", { p_secret: secret, p_place: secret ? null : body.place ?? null });
  if (error) return json(403, { error: error.message }, headers);
  const queue = (data ?? []) as BookingPlace[];

  const results: Record<string, unknown>[] = [];
  await Promise.all(Array.from({ length: atOnce }, async () => {
    for (let place = queue.shift(); place; place = queue.shift()) {
      const result = await checkPlace(place, reader()).catch(() => ({ website: place!.website, result: "unreachable" as const, candidates: [] }));
      const { data: status, error: failed } = await db.rpc("booking_save", { p_place: place.id, p_result: result, p_secret: secret });
      results.push({ place: place.name, ...(failed ? { error: failed.message } : { status }) });
    }
  }));
  return json(200, { results }, headers);
});
