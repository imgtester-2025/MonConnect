import type { Metadata } from "next";
import { LocaleRedirect } from "@/components/locale-redirect";

export const metadata: Metadata = {
  title: "Môn Connect",
  robots: { index: false },
};

// The site is static, so language negotiation for "/" happens in the browser.
export default function RootPage() {
  return (
    <main className="mx-auto max-w-md p-8 text-center">
      <LocaleRedirect />
      {/* Plain links: each locale has its own root layout, so a full page load is required. */}
      {/* eslint-disable @next/next/no-html-link-for-pages */}
      <p>
        <a className="underline" href="/en/">English</a>
        {" · "}
        <a className="underline" href="/cy/" lang="cy">Cymraeg</a>
      </p>
      {/* eslint-enable @next/next/no-html-link-for-pages */}
    </main>
  );
}
