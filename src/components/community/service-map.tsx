"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Notice } from "@/components/auth/field";
import { HelpPlaceFacts } from "@/components/community/local-help";
import { useMapBasics } from "@/components/live-map/hooks";
import { LiveFinder, type LiveItem } from "@/components/live-map/live-finder";
import type { Dictionary, Locale } from "@/lib/i18n";
import { helpPlaces, type HelpPlace, type HelpPlaceRow } from "@/lib/local-help";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

const symbols = { pharmacy: "💊", gp_surgery: "🩺", dentist: "🦷", hospital: "🏥", food_bank: "🥫", advice: "💬", library: "📚", post_office: "📮" } as const;
type ServiceKind = keyof typeof symbols;
type Service = Omit<HelpPlace, "kind"> & { kind: ServiceKind };
const kinds = Object.keys(symbols) as ServiceKind[];

/** Pharmacies, surgeries, food banks and other services, one kind at a time, on a live map. */
export function ServiceMap({ locale, t }: { locale: Locale; t: Dictionary }) {
  const { towns, tiles } = useMapBasics();
  const [services, setServices] = useState<Service[] | "failed" | null>(null);
  const [kind, setKind] = useState<ServiceKind>("pharmacy");

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) return setServices("failed");
    void supabase.from("community_services")
      .select("id, kind, name, name_cy, address, postcode, telephone, website, details, source, source_url, checked_at, point")
      .in("kind", kinds).eq("active", true).not("point", "is", null)
      .then(({ data, error }) => setServices(error || !data ? "failed" : (helpPlaces(data as unknown as HelpPlaceRow[]) as unknown as Service[])));
  }, []);

  const items = useMemo(() => (Array.isArray(services) ? services.filter((s) => s.kind === kind).map((s): LiveItem => {
    // Services added by hand have a postal address that is more exact than their position.
    const destination = s.source === "manual" && s.address && s.postcode ? [s.name, s.address, s.postcode].join(", ") : null;
    return {
      id: s.id, lat: s.lat, lon: s.lon, marker: symbols[s.kind], title: locale === "cy" && s.name_cy ? s.name_cy : s.name,
      details: <div className="text-sm"><HelpPlaceFacts place={s} locale={locale} t={t} /></div>,
      ...(destination ? { destination, approx: true } : {}),
    };
  }) : null), [services, kind, locale, t]);

  if (services === "failed") return <Notice tone="error">{t.liveMap.failed}</Notice>;
  const label = (k: ServiceKind) => (k === "food_bank" || k === "advice" ? t.helpNear.kinds[k] : t.community.kinds[k]);
  const chip = "inline-flex min-h-11 shrink-0 items-center rounded-full px-4 text-sm font-semibold ring-1";
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label={t.helpNear.nearTitle}>
        {kinds.filter((k) => !services || services.some((s) => s.kind === k)).map((k) => (
          <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} data-kind={k}
            className={`${chip} ${kind === k ? "bg-sea-900 text-white ring-sea-900" : "bg-white text-sea-900 ring-slate-300 hover:ring-teal-600"}`}>{label(k)}</button>
        ))}
        <Link href={href(locale, "defibrillators")} className={`${chip} bg-white text-sea-900 ring-slate-300 hover:ring-teal-600`}>{t.helpNear.kinds.defibrillator}</Link>
      </div>
      <LiveFinder locale={locale} t={t} items={items} towns={towns} tiles={tiles} text={{ none: t.helpNear.none }} />
    </div>
  );
}
