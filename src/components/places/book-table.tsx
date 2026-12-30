"use client";

import { useEffect, useState } from "react";
import { countedLink } from "@/components/visits/link-click";
import { format, type Dictionary } from "@/lib/i18n";
import { getSupabase } from "@/lib/supabase/client";

type Links = Record<string, string>;
let pending: Promise<Links> | null = null;

/** Confirmed booking links by place, fetched once and shared by every card on the page. */
function bookingLinks(): Promise<Links> {
  const supabase = getSupabase();
  if (!supabase) return Promise.resolve({});
  pending ??= Promise.resolve(supabase.rpc("bookable_places")).then(({ data, error }) => {
    if (error) pending = null; // ask again next time
    return (data ?? {}) as Links;
  });
  return pending;
}

/** "Book a table", shown only for places with a confirmed online booking page. */
export function BookTable({ id, name, t, detail = false, className = "" }: { id: string; name: string; t: Dictionary; detail?: boolean; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    void bookingLinks().then((links) => current && setUrl(links[id] ?? null));
    return () => { current = false; };
  }, [id]);
  if (!url) return null;
  return (
    <div className={className}>
      <a href={url} {...countedLink("booking", "place", id)} target="_blank" rel="noopener noreferrer nofollow" aria-label={format(t.bookings.bookAt, { name })} data-book-table
        className={`inline-block rounded-full bg-teal-600 font-semibold text-white hover:bg-teal-700 ${detail ? "px-6 py-2.5" : "px-4 py-1.5 text-sm"}`}>
        {t.bookings.book}
      </a>
      {detail && <p className="mt-1 text-sm text-slate-600">{format(t.bookings.opens, { site: new URL(url).hostname.replace(/^www\./, "") })}</p>}
    </div>
  );
}
