"use client";

import { useEffect, useMemo, useState } from "react";
import { Notice } from "@/components/auth/field";
import { useMapBasics } from "@/components/live-map/hooks";
import { LiveFinder, type LiveItem } from "@/components/live-map/live-finder";
import { localName } from "@/components/marketplace/shared";
import type { CommunityBrief } from "@/lib/events";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";
import { pointFromHex } from "@/lib/weather";

interface Village extends CommunityBrief {
  lat: number;
  lon: number;
  community: CommunityBrief;
}

/** Every town and village on a live map, each leading to its community's page. */
export function VillageMap({ locale, t }: { locale: Locale; t: Dictionary }) {
  const { towns, tiles } = useMapBasics();
  const [villages, setVillages] = useState<Village[] | "failed" | null>(null);

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) return setVillages("failed");
    void supabase.from("locations").select("slug, name_en, name_cy, point, community:communities(slug, name_en, name_cy)")
      .eq("active", true).not("community_id", "is", null).not("point", "is", null)
      .then(({ data, error }) => setVillages(error || !data ? "failed"
        : (data as unknown as (CommunityBrief & { point: string; community: CommunityBrief | null })[]).flatMap(({ point, community, ...v }) => {
          const at = pointFromHex(point);
          return at && community ? [{ ...v, ...at, community }] : [];
        })));
  }, []);

  const items = useMemo(() => (Array.isArray(villages) ? villages.map((v): LiveItem => {
    const [title, community] = [localName(v, locale), localName(v.community, locale)];
    return {
      id: v.slug, lat: v.lat, lon: v.lon, marker: "🏘️", title,
      sub: community === title ? null : format(t.liveMap.inCommunity, { place: community }),
      page: { href: `${href(locale, "community")}?slug=${v.community.slug}`, label: t.liveMap.communityPage },
    };
  }) : null), [villages, locale, t]);

  if (villages === "failed") return <Notice tone="error">{t.liveMap.failed}</Notice>;
  return <LiveFinder locale={locale} t={t} items={items} towns={towns} tiles={tiles} text={{ arrived: t.liveMap.arrivedVillage }} />;
}
