import type { Metadata } from "next";
import { LocaleRedirect } from "@/components/locale-redirect";
import { siteNames } from "@/lib/i18n/config";
import { withBase } from "@/lib/routes";

export const metadata: Metadata = {
  title: `${siteNames.en} / ${siteNames.cy}`,
  robots: { index: false },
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
