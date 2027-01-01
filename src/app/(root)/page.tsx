import type { Metadata } from "next";
import { LocaleRedirect } from "@/components/locale-redirect";
import { marketsInBuild, publicEnv, searchEnginesAllowed } from "@/lib/env";
import { marketState } from "@/lib/marketplace/open";
import { siteNames } from "@/lib/i18n/config";
import { getDictionary } from "@/lib/i18n";
import { withBase } from "@/lib/routes";
import { sharing } from "@/lib/share";

export const metadata: Metadata = {
  title: `${siteNames.en} / ${siteNames.cy}`,
  description: getDictionary("en").market.site[marketState(marketsInBuild)].description,
  metadataBase: new URL(publicEnv.NEXT_PUBLIC_SITE_URL),
  // Only sends people on to their language, so search engines list the real home pages instead.
  robots: searchEnginesAllowed ? undefined : { index: false, follow: false },
  alternates: { canonical: "/en/", languages: { en: "/en/", cy: "/cy/", "x-default": "/en/" } },
  // The address people are most likely to paste into Facebook or WhatsApp.
  ...sharing("en"),
};

// The site is static, so language negotiation for "/" happens in the browser.
export default function RootPage() {
  return (
    <main className="mx-auto max-w-md p-8 text-center">
      <LocaleRedirect />
      {/* Plain links: each locale has its own root layout, so a full page load is required. */}
      <p>
        <a className="underline" href={withBase("/en/")}>English</a>
        {" · "}
        <a className="underline" href={withBase("/cy/")} lang="cy">Cymraeg</a>
      </p>
    </main>
  );
}
