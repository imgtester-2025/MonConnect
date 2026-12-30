import { optedOut } from "@/components/visits/opted-out";
import { looksLikeBot, visitorToken } from "@/lib/business/model";
import { publicEnv } from "@/lib/env";
import { getSupabase } from "@/lib/supabase/client";

/** Sent with keepalive, which supabase-js can't do, so it still goes when a phone switches to another app. */
async function record(kind: "website" | "booking", item: "business" | "place", id: string) {
  const supabase = getSupabase();
  if (!supabase || optedOut() || looksLikeBot(navigator.userAgent, Boolean(navigator.webdriver))) return;
  // Signed in, so the database can leave staff out.
  const { data } = await supabase.auth.getSession();
  const key = publicEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  await fetch(`${publicEnv.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/record_link_click`, {
    method: "POST",
    keepalive: true,
    headers: { "Content-Type": "application/json", apikey: key, ...(data.session && { Authorization: `Bearer ${data.session.access_token}` }) },
    body: JSON.stringify({ p_kind: kind, p_item: item, p_id: id, p_visitor: visitorToken(() => crypto.randomUUID()) }),
  });
}

/** Props for a link to a business's own website or booking page, so that following it is counted. The link works the same either way. */
export function countedLink(kind: "website" | "booking", item: "business" | "place", id: string) {
  const count = () => void record(kind, item, id).catch(() => undefined);
  return {
    onClick: count,
    // The middle button opens a link in a new tab without a click event.
    onAuxClick: (e: React.MouseEvent) => {
      if (e.button === 1) count();
    },
  };
}
