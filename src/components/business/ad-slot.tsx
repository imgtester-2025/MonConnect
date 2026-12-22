"use client";

import { useEffect, useRef, useState } from "react";
import { creativeStorageUrl } from "@/components/business/shared";
import { DemoBadge } from "@/components/marketplace/shared";
import { creativeSrc, looksLikeBot, visitorToken } from "@/lib/business/model";
import { format, type Dictionary } from "@/lib/i18n";
import { getSupabase } from "@/lib/supabase/client";

interface Ad {
  advertisement_id: string;
  image_path: string;
  width: number;
  height: number;
  alt_text: string;
  destination_url: string;
  organisation_name: string;
  origin: "genuine" | "demo";
}

// Kept in memory only, so counting adverts stores nothing on the visitor's device.
function token(): string {
  return visitorToken(() => crypto.randomUUID());
}

/**
 * An advert placement. Shows nothing when no approved campaign is serving, so empty
 * slots never pretend to be adverts. Every advert is labelled Sponsored.
 */
export function AdSlot({ placement, t, categoryId, localityId, className = "", desktopOnly = false }: {
  placement: string; t: Dictionary; categoryId?: string | null; localityId?: string | null; className?: string;
  /** Not loaded at all on narrow screens, so an advert nobody sees isn't counted. */
  desktopOnly?: boolean;
}) {
  const supabase = getSupabase();
  const [ads, setAds] = useState<Ad[] | null>(null);
  const seen = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!supabase || (desktopOnly && !window.matchMedia("(min-width: 1024px)").matches)) return;
    let active = true;
    // Ask for both a desktop and a mobile creative where the placement has both sizes.
    supabase.rpc("ads_for_placement", { p_placement: placement, p_category: categoryId ?? null, p_locality: localityId ?? null, p_limit: 4 })
      .then(({ data }) => {
        if (active) setAds((data ?? []) as Ad[]);
      });
    return () => {
      active = false;
    };
  }, [supabase, placement, categoryId, localityId, desktopOnly]);

  const ad = pickForViewport(ads);

  useEffect(() => {
    if (!supabase || !ad || seen.current.has(ad.advertisement_id)) return;
    seen.current.add(ad.advertisement_id);
    // Query builders only send when awaited, so finish with then().
    void supabase.rpc("record_ad_event", {
      p_ad: ad.advertisement_id, p_kind: "impression", p_visitor: token(),
      p_is_bot: looksLikeBot(navigator.userAgent, Boolean(navigator.webdriver)),
    }).then(() => undefined);
  }, [supabase, ad]);

  if (!supabase || !ad) return null;
  const src = creativeSrc(ad.image_path, (p) => creativeStorageUrl(supabase, p));

  return (
    <aside aria-label={t.business.ad.sponsored} className={`mx-auto w-fit max-w-full ${className}`}>
      <p className="mb-1 flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
        {t.business.ad.sponsored}
        {ad.origin === "demo" && <DemoBadge t={t} />}
      </p>
      <a
        href={ad.destination_url}
        target="_blank"
        rel="sponsored noopener noreferrer"
        onClick={() =>
          void supabase.rpc("record_ad_event", {
            p_ad: ad.advertisement_id, p_kind: "click", p_visitor: token(),
            p_is_bot: looksLikeBot(navigator.userAgent, Boolean(navigator.webdriver)),
          }).then(() => undefined)
        }
        className="block focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
        title={format(t.business.ad.by, { name: ad.organisation_name })}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- advert creative at its exact booked size */}
        <img src={src} alt={ad.alt_text} width={ad.width} height={ad.height} className="h-auto max-w-full rounded" loading="lazy" />
      </a>
    </aside>
  );
}

function pickForViewport(ads: Ad[] | null): Ad | null {
  if (!ads || ads.length === 0) return null;
  const narrow = typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;
  const sorted = [...ads].sort((a, b) => b.width - a.width);
  // Wide creatives on desktop; the narrowest one that fits on phones.
  if (!narrow) return sorted[0];
  return [...sorted].reverse().find((a) => a.width <= window.innerWidth) ?? sorted[sorted.length - 1];
}
