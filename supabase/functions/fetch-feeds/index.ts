// Supabase Edge Function: the news and events bots. Reads RSS/Atom and iCalendar feeds
// and stores headlines, short excerpts and event dates through feeds_ingest.
//
// Two ways in, both checked by the database rather than here:
//   * Automatic runs: pg_cron calls this function with the x-feed-secret header that the
//     database generated when an administrator switched automatic updates on.
//   * "Fetch now" in Admin → News and events: runs with the administrator's own token.
// Organisers' web pages (kind "page") are read by _shared/event-pages.ts: robots.txt is
// respected, pages are opened one at a time, and only facts and a link are kept.
// Each feed is read on its own, so one failing feed doesn't stop the others.
// Deploy: merged to main (supabase/config.toml, verify_jwt = false because pg_cron has
// no user token). Secrets: ALLOWED_ORIGINS
import { createClient } from "npm:@supabase/supabase-js@2";
import { eventItems, type FeedSource, newsItems, parseIcal, parseXmlFeed, type PlaceTerm } from "../_shared/feeds.ts";
import { readEventPage, robotsAllow } from "../_shared/event-pages.ts";
import { cors, env, json } from "../_shared/http.ts";

const userAgent = "MonConnect-feeds/1.0 (community information site for Anglesey)";
const maxBytes = 3 * 1024 * 1024;
const timeoutMs = 20000;

interface Fetched {
  status: "ok" | "not_modified" | "error";
  body?: string;
  etag?: string | null;
  lastModified?: string | null;
  error?: string;
}

async function fetchFeed(source: FeedSource): Promise<Fetched> {
  const headers: Record<string, string> = {
    "User-Agent": userAgent,
    Accept: source.kind === "ical" ? "text/calendar, text/plain;q=0.8" : "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8",
  };
  if (source.etag) headers["If-None-Match"] = source.etag;
  if (source.last_modified) headers["If-Modified-Since"] = source.last_modified;
  try {
    const res = await fetch(source.url, { headers, redirect: "follow", signal: AbortSignal.timeout(timeoutMs) });
    if (res.status === 304) return { status: "not_modified" };
    if (!res.ok) return { status: "error", error: `${new URL(source.url).host} returned ${res.status}` };
    const length = Number(res.headers.get("content-length") ?? 0);
    if (length > maxBytes) return { status: "error", error: "The feed is too large" };
    const body = await res.text();
    if (body.length > maxBytes) return { status: "error", error: "The feed is too large" };
    return { status: "ok", body, etag: res.headers.get("etag"), lastModified: res.headers.get("last-modified") };
  } catch (err) {
    return { status: "error", error: err instanceof Error && err.name === "TimeoutError" ? "The feed took too long to answer" : `Could not reach ${new URL(source.url).host}` };
  }
}

/** Opens an organiser's pages one at a time, only on the source's own site and only where robots.txt allows. */
async function pageGetter(source: FeedSource): Promise<(url: string) => Promise<string>> {
  const { origin, host } = new URL(source.url);
  const open = async (url: string) => {
    const res = await fetch(url, { headers: { "User-Agent": userAgent, Accept: "text/html, text/plain;q=0.8" }, redirect: "follow", signal: AbortSignal.timeout(timeoutMs) });
    if (new URL(res.url || url).host.replace(/^www\./, "") !== host.replace(/^www\./, "")) throw new Error(`${host} sent us to another site`);
    return res;
  };
  const robots = await open(`${origin}/robots.txt`);
  if (!robots.ok && robots.status >= 500) throw new Error(`${host} returned ${robots.status}`);
  const rules = robots.ok ? await robots.text() : "";
  let first = true;
  return async (url) => {
    const { pathname, search, origin: from } = new URL(url);
    if (from !== origin) throw new Error("That page is on another site");
    if (!robotsAllow(rules, pathname + search)) throw new Error(`${host} asks robots not to read this page`);
    if (!first) await new Promise((done) => setTimeout(done, 1000));
    first = false;
    const res = await open(url);
    if (!res.ok) throw new Error(`${host} returned ${res.status}`);
    const body = await res.text();
    if (body.length > maxBytes) throw new Error("The page is too large");
    return body;
  };
}

async function readPages(source: FeedSource, terms: PlaceTerm[]): Promise<Record<string, unknown>> {
  try {
    const get = await pageGetter(source);
    return { status: "ok", ...(await readEventPage({ ...source, reader: source.reader ?? null }, get, terms)) };
  } catch (err) {
    const known = err instanceof Error && err.name === "Error";
    return { status: "error", error: known ? err.message : `Could not reach ${new URL(source.url).host}` };
  }
}

Deno.serve(async (req) => {
  const headers = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, headers);

  const secret = req.headers.get("x-feed-secret");
  const authorization = req.headers.get("authorization") ?? "";
  if (!secret && !authorization.startsWith("Bearer ")) return json(401, { error: "sign_in_required" }, headers);
  const db = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
    auth: { persistSession: false },
    global: { headers: secret ? {} : { Authorization: authorization } },
  });

  let body: { source?: string } = {};
  try {
    body = await req.json();
  } catch {
    // An empty body means "whatever is due".
  }
  const { data: due, error: dueError } = await db.rpc("feeds_due", { p_secret: secret, p_source: secret ? null : body.source ?? null });
  if (dueError) return json(403, { error: dueError.message }, headers);
  const sources = (due ?? []) as FeedSource[];
  if (sources.length === 0) return json(200, { results: [] }, headers);

  const { data: termData } = await db.rpc("feeds_place_terms");
  const terms = (termData ?? []) as PlaceTerm[];

  const results: Record<string, unknown>[] = [];
  for (const source of sources) {
    let payload: Record<string, unknown>;
    const got: Fetched = source.kind === "page" ? { status: "ok" } : await fetchFeed(source);
    if (source.kind === "page") {
      payload = await readPages(source, terms);
    } else if (got.status !== "ok") {
      payload = { status: got.status, error: got.error };
    } else {
      try {
        const mapped = source.kind === "ical"
          ? eventItems(source, parseIcal(got.body!), terms)
          : newsItems(source, parseXmlFeed(got.body!), terms);
        const looksEmpty = mapped.items.length === 0 && mapped.skipped === 0 && !/<(rss|feed|rdf:RDF)\b|BEGIN:VCALENDAR/i.test(got.body!);
        payload = looksEmpty
          ? { status: "error", error: "The address did not return a feed" }
          : { status: "ok", items: mapped.items, skipped: mapped.skipped, complete: "complete" in mapped && mapped.complete, etag: got.etag, last_modified: got.lastModified };
      } catch {
        payload = { status: "error", error: "The feed could not be read" };
      }
    }
    const { data, error } = await db.rpc("feeds_ingest", { p_source: source.id, p_result: payload, p_secret: secret });
    results.push({ source: source.id, ...(error ? { status: "error", error: error.message } : data) });
  }
  return json(200, { results }, headers);
});
