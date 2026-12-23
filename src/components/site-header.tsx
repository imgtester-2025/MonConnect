"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { AccountLink } from "@/components/account-link";
import { GuideLink } from "@/components/places/save-button";
import { LogoMark } from "@/components/logo";
import { useSiteState } from "@/components/site-state";
import { switchLocalePath, type Dictionary, type Locale } from "@/lib/i18n";
import { href, primaryNav, withBase } from "@/lib/routes";

export function SiteHeader({ locale, t }: { locale: Locale; t: Dictionary }) {
  const pathname = usePathname() ?? `/${locale}/`;
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const { radio } = useSiteState();
  const otherLocale: Locale = locale === "en" ? "cy" : "en";

  useEffect(() => setOpen(false), [pathname]);

  const isActive = (slug: string) => pathname.startsWith(`/${locale}/${slug}`);

  const search = (id: string, className: string) => (
    <form action={withBase(href(locale, "search"))} method="get" role="search" className={className}>
      <label htmlFor={id} className="sr-only">{t.search.label}</label>
      <div className="flex">
        <input id={id} name="q" type="search" placeholder={t.search.label}
          className="w-full min-w-0 rounded-l-full border-0 bg-white px-4 py-2 text-slate-900 placeholder:text-slate-600" />
        <button type="submit" aria-label={t.search.submit} className="rounded-r-full bg-sun-400 px-4 text-sea-900 hover:bg-sun-300">
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
            <circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5L21 21" />
          </svg>
        </button>
      </div>
    </form>
  );

  return (
    <header className="bg-sea-900 text-white">
      <div className="mx-auto flex max-w-6xl items-center gap-2 px-3 py-2.5 min-[360px]:px-4 lg:gap-5">
        <Link href={href(locale)} className="mr-auto flex shrink-0 items-center gap-1.5 font-display text-base font-semibold min-[360px]:gap-2 min-[360px]:text-xl sm:text-2xl lg:mr-0">
          <LogoMark className="h-7 w-7 min-[360px]:h-9 min-[360px]:w-9 sm:h-10 sm:w-10" />
          {t.meta.siteName}
        </Link>

        {search("site-search", "hidden max-w-sm flex-1 lg:mr-auto lg:block")}

        <nav aria-label={t.nav.account} className="flex shrink-0 items-center gap-1 text-sm sm:gap-2">
          <Link
            href={switchLocalePath(pathname, otherLocale)}
            hrefLang={otherLocale}
            lang={otherLocale}
            aria-label={t.language.switchLabel}
            className="rounded-full px-2 py-1.5 font-semibold hover:bg-sea-800 sm:px-3"
            onClick={() => window.localStorage.setItem("mc-locale", otherLocale)}
          >
            {t.language.switchTo}
          </Link>
          <GuideLink locale={locale} t={t} />
          {/* The menu row below is full, so on wide screens Radio sits up here. */}
          {radio && (
            <Link href={href(locale, "radio")} aria-current={isActive("radio") ? "page" : undefined}
              className="hidden rounded-full px-3 py-1.5 hover:bg-sea-800 aria-[current=page]:bg-sun-400 aria-[current=page]:font-semibold aria-[current=page]:text-sea-900 lg:inline-block">
              {t.radio.title}
            </Link>
          )}
          <Link href={href(locale, "advertise")} className="hidden rounded-full px-3 py-1.5 hover:bg-sea-800 lg:inline-block">
            {t.nav.advertise}
          </Link>
          <Link
            href={href(locale, "account/listings/edit")}
            className="hidden rounded-full bg-sun-400 px-4 py-1.5 font-bold text-sea-900 hover:bg-sun-300 md:inline-block"
          >
            {t.nav.postListing}
          </Link>
          <AccountLink locale={locale} t={t} />
          <button
            type="button"
            className="flex h-10 items-center gap-2 rounded-full px-2 hover:bg-sea-800 lg:hidden"
            aria-expanded={open}
            aria-controls={menuId}
            onClick={() => setOpen((v) => !v)}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <path d={open ? "M6 6l12 12M18 6L6 18" : "M4 7h16M4 12h16M4 17h16"} />
            </svg>
            <span className="sr-only sm:not-sr-only">{open ? t.nav.closeMenu : t.nav.menu}</span>
          </button>
        </nav>

      </div>

      <nav aria-label={t.nav.primary} className={`border-t border-sea-800/70 ${open ? "" : "max-lg:border-t-0"}`}>
        {open && search("menu-search", "px-4 pt-3 lg:hidden")}
        <ul
          id={menuId}
          className={`${open ? "flex" : "hidden"} mx-auto max-w-6xl flex-col px-2 py-2 lg:flex lg:py-1.5 lg:flex-row lg:flex-wrap lg:gap-x-0.5`}
        >
          <li>
            <Link
              href={href(locale)}
              aria-current={pathname === `/${locale}/` || pathname === `/${locale}` ? "page" : undefined}
              className="block rounded-full px-4 py-2 lg:px-2.5 font-semibold hover:bg-sea-800 aria-[current=page]:bg-sun-400 aria-[current=page]:text-sea-900"
            >
              {t.nav.home}
            </Link>
          </li>
          {primaryNav.map((item) => (
            <li key={item.slug}>
              <Link
                href={href(locale, item.slug)}
                aria-current={isActive(item.slug) ? "page" : undefined}
                className="block rounded-full px-4 py-2 lg:px-2.5 font-semibold hover:bg-sea-800 aria-[current=page]:bg-sun-400 aria-[current=page]:text-sea-900"
              >
                {t.nav[item.nav]}
              </Link>
            </li>
          ))}
          {radio && (
            <li className="lg:hidden">
              <Link href={href(locale, "radio")} aria-current={isActive("radio") ? "page" : undefined}
                className="block rounded-full px-4 py-2 font-semibold hover:bg-sea-800 aria-[current=page]:bg-sun-400 aria-[current=page]:text-sea-900">
                {t.radio.title}
              </Link>
            </li>
          )}
          <li className="md:hidden">
            <Link href={href(locale, "account/listings/edit")} className="block rounded-full px-4 py-2 font-semibold hover:bg-sea-800">{t.nav.postListing}</Link>
          </li>
          <li className="lg:hidden"><GuideLink locale={locale} t={t} onMenu /></li>
          <li className="lg:hidden">
            <Link href={href(locale, "advertise")} className="block rounded-full px-4 py-2 font-semibold hover:bg-sea-800">
              {t.nav.advertise}
            </Link>
          </li>
          <li className="lg:hidden">
            <Link href={href(locale, "help")} className="block rounded-full px-4 py-2 font-semibold hover:bg-sea-800">
              {t.nav.help}
            </Link>
          </li>
        </ul>
      </nav>
    </header>
  );
}
