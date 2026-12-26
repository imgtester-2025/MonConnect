"use client";

import { useMemo } from "react";
import { useMapBasics } from "@/components/live-map/hooks";
import { LiveFinder, type LiveItem } from "@/components/live-map/live-finder";
import { DemoBadge, localName } from "@/components/marketplace/shared";
import type { Dictionary, Locale } from "@/lib/i18n";
import { placeAddress, placeName, placeSymbol, type PlaceCard } from "@/lib/places";
import { href } from "@/lib/routes";

/** Places to eat, visit or play sport on a live map. `places` is null until they have loaded. */
export function PlaceMap({ places, locale, t }: { places: PlaceCard[] | null; locale: Locale; t: Dictionary }) {
  const { towns, tiles } = useMapBasics();
  const items = useMemo(() => places && places.map((p): LiveItem => {
    const address = [p.address, p.postcode].filter(Boolean).join(", ");
    const destination = placeAddress(p);
    return {
      id: p.id, lat: p.lat, lon: p.lon, marker: placeSymbol[p.type], title: placeName(p, locale),
      sub: [t.places.type[p.type], p.community && localName(p.community, locale)].filter(Boolean).join(" · "),
      details: (address || p.origin === "demo") && <>{address && <p className="text-slate-700">{address}</p>}{p.origin === "demo" && <DemoBadge t={t} />}</>,
      page: { href: `${href(locale, "place")}?id=${p.id}`, label: t.liveMap.more },
      ...(destination ? { destination, approx: true } : {}),
    };
  }), [places, locale, t]);
  return <LiveFinder locale={locale} t={t} items={items} towns={towns} tiles={tiles} text={{ none: t.places.none }} />;
}
