"use client";

import { usePathname } from "next/navigation";
import type { Locale } from "@/lib/i18n";
import { inSection } from "@/lib/routes";

/** Parts of the site's frame that the admin centre does without: the footer, garland and app prompt. */
export function PublicOnly({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  return inSection(usePathname() ?? "", locale, "admin") ? null : children;
}
