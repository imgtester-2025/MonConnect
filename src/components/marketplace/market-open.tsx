"use client";

import Link from "next/link";
import { Notice } from "@/components/auth/field";
import { useSiteState } from "@/components/site-state";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import type { ListingKind } from "@/lib/marketplace/model";
import { marketState, pageOpen } from "@/lib/marketplace/open";
import { href } from "@/lib/routes";

/** Shows its children unless they lead to a marketplace that is switched off. */
export function PageOpenOnly({ slug, children, fallback = null }: { slug: string; children: React.ReactNode; fallback?: React.ReactNode }) {
  return <>{pageOpen(slug, useSiteState().markets) ? children : fallback}</>;
}

/** Wording that depends on which marketplaces are open. */
export function MarketText({ t, text }: { t: Dictionary; text: "hero" | "life" | "join" }) {
  return <>{t.market.site[marketState(useSiteState().markets)][text]}</>;
}

/** What a marketplace's page says while it is switched off. */
export function MarketClosed({ kind, locale, t }: { kind: ListingKind; locale: Locale; t: Dictionary }) {
  const c = t.market.closed;
  return (
    <>
      <Notice tone="info">{format(c.body, { section: t.market.kinds[kind] })}</Notice>
      <p className="mt-4"><Link href={href(locale, "businesses")} className="font-semibold text-teal-700 underline">{c.businesses}</Link></p>
    </>
  );
}
