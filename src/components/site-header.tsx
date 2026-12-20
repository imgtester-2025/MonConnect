"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { AccountLink } from "@/components/account-link";
import { switchLocalePath, type Dictionary, type Locale } from "@/lib/i18n";
import { href, primaryNav } from "@/lib/routes";

export function SiteHeader({ locale, t }: { locale: Locale; t: Dictionary }) {
  const pathname = usePathname() ?? `/${locale}/`;
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const otherLocale: Locale = locale === "en" ? "cy" : "en";

  useEffect(() => setOpen(false), [pathname]);

  const isActive = (slug: string) => pathname.startsWith(`/${locale}/${slug}`);

  return (
    <header className="bg-sea-900 text-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3">
        <Link href={href(locale)} className="mr-auto flex items-center gap-2 text-xl font-bold tracking-tight">
          <svg aria-hidden="true" viewBox="0 0 32 32" className="h-8 w-8">
            <circle cx="16" cy="16" r="16" fill="#0f8486" />
            <path d="M4 19c4-3 8 3 12 0s8 3 12 0v6H4z" fill="#e3eef6" />
          </svg>
          {t.meta.siteName}
        </Link>

        <nav aria-label={t.nav.account} className="flex items-center gap-2 text-sm">
          <Link
            href={switchLocalePath(pathname, otherLocale)}
            hrefLang={otherLocale}
            lang={otherLocale}
            aria-label={t.language.switchLabel}
            className="rounded px-2 py-1.5 font-semibold hover:bg-sea-800"
            onClick={() => window.localStorage.setItem("mc-locale", otherLocale)}
          >
            {t.language.switchTo}
          </Link>
          <Link href={href(locale, "advertise")} className="hidden rounded px-2 py-1.5 hover:bg-sea-800 sm:inline-block">
            {t.nav.advertise}
          </Link>
          <Link
            href={href(locale, "freebay")}
            className="hidden rounded bg-teal-600 px-3 py-1.5 font-semibold hover:bg-teal-700 sm:inline-block"
          >
            {t.nav.postListing}
          </Link>
          <AccountLink locale={locale} t={t} />
          <button
            type="button"
            className="rounded px-2 py-1.5 hover:bg-sea-800 lg:hidden"
            aria-expanded={open}
            aria-controls={menuId}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? t.nav.closeMenu : t.nav.menu}
          </button>
        </nav>

        <form action={href(locale, "search")} method="get" role="search" className="order-last w-full">
          <label htmlFor="site-search" className="sr-only">
            {t.search.label}
          </label>
          <div className="flex">
            <input
              id="site-search"
              name="q"
              type="search"
              placeholder={t.search.placeholder}
              className="w-full rounded-l-md border-0 bg-white px-3 py-2 text-slate-900 placeholder:text-slate-500"
            />
            <button type="submit" className="rounded-r-md bg-teal-600 px-4 font-semibold hover:bg-teal-700">
              {t.search.submit}
            </button>
          </div>
        </form>
      </div>

      <nav aria-label={t.nav.primary} className="border-t border-sea-800">
        <ul
          id={menuId}
          className={`${open ? "flex" : "hidden"} mx-auto max-w-6xl flex-col px-2 py-2 lg:flex lg:flex-row lg:flex-wrap lg:gap-1`}
        >
          <li>
            <Link
              href={href(locale)}
              aria-current={pathname === `/${locale}/` || pathname === `/${locale}` ? "page" : undefined}
              className="block rounded px-3 py-2 hover:bg-sea-800 aria-[current=page]:bg-sea-800 aria-[current=page]:font-semibold"
            >
              {t.nav.home}
            </Link>
          </li>
          {primaryNav.map((item) => (
            <li key={item.slug}>
              <Link
                href={href(locale, item.slug)}
                aria-current={isActive(item.slug) ? "page" : undefined}
                className="block rounded px-3 py-2 hover:bg-sea-800 aria-[current=page]:bg-sea-800 aria-[current=page]:font-semibold"
              >
                {t.nav[item.nav]}
              </Link>
            </li>
          ))}
          <li className="lg:hidden">
            <Link href={href(locale, "advertise")} className="block rounded px-3 py-2 hover:bg-sea-800">
              {t.nav.advertise}
            </Link>
          </li>
          <li className="lg:hidden">
            <Link href={href(locale, "help")} className="block rounded px-3 py-2 hover:bg-sea-800">
              {t.nav.help}
            </Link>
          </li>
        </ul>
      </nav>
    </header>
  );
}
