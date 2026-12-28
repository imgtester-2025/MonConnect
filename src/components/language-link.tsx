"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { switchLocalePath, type Dictionary, type Locale } from "@/lib/i18n";

function SwitchLink({ locale, t, query = "" }: { locale: Locale; t: Dictionary; query?: string }) {
  const pathname = usePathname() ?? `/${locale}/`;
  const other: Locale = locale === "en" ? "cy" : "en";
  const [hash, setHash] = useState("");
  const readHash = () => setHash(window.location.hash);

  // Pages can change the anchor without any event (history.replaceState), so it is also read again
  // just before the link is used: on hover, press and focus. That keeps "open in new tab" right too.
  useEffect(() => {
    readHash();
    window.addEventListener("hashchange", readHash);
    return () => window.removeEventListener("hashchange", readHash);
  }, [pathname, query]);

  return (
    <Link
      href={switchLocalePath(pathname, other, query, hash)}
      hrefLang={other}
      lang={other}
      aria-label={t.language.switchLabel}
      className="rounded-full px-1 py-1.5 font-semibold hover:bg-sea-800 sm:px-3"
      onPointerEnter={readHash}
      onPointerDown={readHash}
      onFocus={readHash}
      onClick={() => window.localStorage.setItem("mc-locale", other)}
    >
      {t.language.switchTo}
    </Link>
  );
}

function SwitchLinkWithQuery(props: { locale: Locale; t: Dictionary }) {
  return <SwitchLink {...props} query={useSearchParams().toString()} />;
}

/** Opens the same page in the other language, keeping what the address says after the path (which business, filters, anchor). */
export function LanguageLink(props: { locale: Locale; t: Dictionary }) {
  // The query is only known in the browser: the built page holds the plain link until then.
  return (
    <Suspense fallback={<SwitchLink {...props} />}>
      <SwitchLinkWithQuery {...props} />
    </Suspense>
  );
}
