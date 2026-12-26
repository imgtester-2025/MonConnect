import type { Metadata } from "next";
import { LocaleRedirect } from "@/components/locale-redirect";
import { publicEnv, searchEnginesAllowed } from "@/lib/env";
import { siteNames } from "@/lib/i18n/config";
import { withBase } from "@/lib/routes";

export const metadata: Metadata = {
  title: `${siteNames.en} / ${siteNames.cy}`,
  metadataBase: new URL(publicEnv.NEXT_PUBLIC_SITE_URL),
  // Sends people on to their language, so search engines may follow it to the real home pages.
  robots: searchEnginesAllowed ? undefined : { index: false, follow: false },
  alternates: { languages: { en: "/en/", cy: "/cy/", "x-default": "/" } },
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
