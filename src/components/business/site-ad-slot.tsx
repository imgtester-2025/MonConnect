"use client";

import { usePathname } from "next/navigation";
import { AdSlot } from "@/components/business/ad-slot";
import { showsSiteAds } from "@/lib/business/model";
import type { Dictionary } from "@/lib/i18n";

/** The header and footer adverts, on public pages only. Takes no space when nothing is running. */
export function SiteAdSlot({ placement, t }: { placement: "header" | "footer"; t: Dictionary }) {
  return showsSiteAds(usePathname()) ? <AdSlot key={placement} placement={placement} t={t} className="px-4 py-3" /> : null;
}
