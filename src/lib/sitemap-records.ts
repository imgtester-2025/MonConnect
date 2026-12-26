import { publicEnv } from "@/lib/env";

/** A public page whose record is chosen by ?id= or ?slug=. */
export interface RecordPage { path: string; param: "id" | "slug"; value: string }

const PAGE = 500;
const EVENT_DAYS = 90;

async function ask<T>(path: string, body?: unknown): Promise<T> {
  const key = publicEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  const res = await fetch(`${publicEnv.NEXT_PUBLIC_SUPABASE_URL!.replace(/\/+$/, "")}/rest/v1/${path}`, {
    method: body ? "POST" : "GET",
    headers: { apikey: key, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`${path.split("?")[0]}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

const pagesOf = (path: string, param: "id" | "slug", values: string[]): RecordPage[] => [...new Set(values)].map((value) => ({ path, param, value }));

async function places(): Promise<RecordPage[]> {
  const ids: string[] = [];
  for (const kind of ["visit", "eat_drink", "sport"]) {
    for (let offset = 0, total = 1; offset < total;) {
      const got = await ask<{ total: number; rows: { id: string }[] }>("rpc/places_list", { p_kind: kind, p_limit: PAGE, p_offset: offset });
      if (!got.rows.length) break;
      ids.push(...got.rows.map((r) => r.id));
      total = got.total;
      offset += got.rows.length;
    }
  }
  return pagesOf("place", "id", ids);
}

async function businesses(): Promise<RecordPage[]> {
  const slugs: string[] = [];
  for (;;) {
    const rows = await ask<{ slug: string }[]>(`organisations?select=slug&directory_status=eq.published&deleted_at=is.null&order=slug&limit=${PAGE}&offset=${slugs.length}`);
    slugs.push(...rows.map((r) => r.slug));
    if (rows.length < PAGE) return pagesOf("business", "slug", slugs);
  }
}

async function communities(): Promise<RecordPage[]> {
  const rows = await ask<{ slug: string; entries: unknown[] }[]>("communities?select=slug,entries:history_entries(id)&active=eq.true&entries.active=eq.true&order=slug");
  return [
    ...pagesOf("community", "slug", rows.map((r) => r.slug)),
    ...pagesOf("community-history", "slug", rows.filter((r) => r.entries.length).map((r) => r.slug)),
  ];
}

async function events(): Promise<RecordPage[]> {
  const from = new Date();
  const to = new Date(from.getTime() + EVENT_DAYS * 86_400_000);
  const rows = await ask<{ id: string }[]>("rpc/events_list", { p_from: from.toISOString(), p_to: to.toISOString() });
  return pagesOf("event", "id", rows.map((r) => r.id));
}

/**
 * The places, businesses, communities and events on the site when it is built, for the sitemap. A
 * section that can't be read is left out until the next build: search engines still reach it by links.
 */
export async function recordPages(): Promise<RecordPage[]> {
  if (!publicEnv.NEXT_PUBLIC_SUPABASE_URL || !publicEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY) return [];
  const found = await Promise.allSettled([places(), businesses(), communities(), events()]);
  return found.flatMap((r) => {
    if (r.status === "fulfilled") return r.value;
    console.warn(`Sitemap: left a section out (${r.reason instanceof Error ? r.reason.message : r.reason})`);
    return [];
  });
}
