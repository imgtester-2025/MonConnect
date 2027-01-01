"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { AccountLink } from "@/components/account-link";
import { GuideLink } from "@/components/places/save-button";
import { LanguageLink } from "@/components/language-link";
import { LogoMark } from "@/components/logo";
import { IslandMark } from "@/components/magazine/island-mark";
import { useSiteState } from "@/components/site-state";
import type { Dictionary, Locale } from "@/lib/i18n";
import { pageOpen } from "@/lib/marketplace/open";
import { href, inSection, mainNav, withBase, type NavItem } from "@/lib/routes";
import { byLabel } from "@/lib/sort";

const topItem = "block rounded-full px-4 py-2 lg:max-xl:px-3 text-left font-semibold hover:bg-sea-800 aria-[current=page]:bg-sun-400 aria-[current=page]:text-sea-900";

export function SiteHeader({ locale, t }: { locale: Locale; t: Dictionary }) {
  const pathname = usePathname() ?? `/${locale}/`;
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const { radio, donations, markets, islander } = useSiteState();

  const [group, setGroup] = useState<string | null>(null);
  const menuRef = useRef<HTMLElement>(null);

  useEffect(() => {
    setOpen(false);
    setGroup(null);
  }, [pathname]);

  // An open group closes on Escape, and on wide screens on a click or a move of focus elsewhere.
  useEffect(() => {
    if (!group) return;
    const nav = menuRef.current;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setGroup(null);
      nav?.querySelector<HTMLElement>('[aria-expanded="true"]')?.focus();
    };
    const onLeave = (e: Event) => {
      if (window.matchMedia("(min-width: 64rem)").matches && !nav?.contains(e.target as Node)) setGroup(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onLeave);
    document.addEventListener("focusin", onLeave);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onLeave);
      document.removeEventListener("focusin", onLeave);
    };
  }, [group]);

  // The admin centre has its own menu and search, so the public ones step aside there.
  const admin = inSection(pathname, locale, "admin");
  const isActive = (slug: string) => inSection(pathname, locale, slug);
  const label = (nav: NavItem["nav"]) =>
    nav === "myGuide" ? t.explore.guide.nav : nav === "localHelp" ? t.helpNear.title : nav === "radio" ? t.radio.title : nav === "donate" ? t.donations.nav : nav === "islander" ? t.magazine.title : t.nav[nav];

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
      <div className={`${admin ? "lg:px-6" : "mx-auto max-w-6xl"} flex flex-wrap items-center gap-2 px-3 py-2.5 min-[360px]:px-4 lg:flex-nowrap lg:gap-5`}>
        <Link href={href(locale)} className="flex grow basis-[min-content] items-center gap-1.5 font-display text-[min(1rem,5vw)] font-semibold leading-none min-[360px]:gap-2 min-[360px]:text-[min(1.25rem,5.5vw)] sm:text-2xl lg:grow-0 lg:basis-auto">
          <span className="relative shrink-0">
            <LogoMark className="h-7 w-7 min-[360px]:h-9 min-[360px]:w-9 sm:h-10 sm:w-10" />
            <span aria-hidden="true" className="season-badge" />
          </span>
          {/* Goes onto two lines when a small phone also has to fit the signed-in buttons. With enlarged text the buttons drop below. */}
          <span>{t.meta.siteName}</span>
        </Link>

        {!admin && search("site-search", "hidden max-w-sm flex-1 lg:mr-auto lg:block")}

        <nav aria-label={t.nav.account} className="ml-auto flex shrink-0 items-center gap-0.5 text-sm sm:gap-2">
          <LanguageLink locale={locale} t={t} />
          {admin ? (
            <Link href={href(locale)} className="hidden rounded-full px-3 py-1.5 font-semibold hover:bg-sea-800 sm:inline-block">{t.admin.viewSite}</Link>
          ) : (
            <>
              <GuideLink locale={locale} t={t} />
              {pageOpen("account/listings/edit", markets) && <Link
                href={href(locale, "account/listings/edit")}
                className="hidden rounded-full bg-sun-400 px-4 py-1.5 font-bold text-sea-900 hover:bg-sun-300 md:inline-block"
              >
                {t.nav.postListing}
              </Link>}
            </>
          )}
          <AccountLink locale={locale} t={t} />
          {!admin && <button
            type="button"
            className="flex h-10 items-center gap-2 rounded-full px-2 hover:bg-sea-800 lg:hidden"
            aria-expanded={open}
            aria-controls={menuId}
            onClick={() => {
              // Opens on the group the visitor is already in.
              const here = mainNav.find((e) => "group" in e && e.items.some((i) => isActive(i.slug)));
              setGroup(!open && here && "group" in here ? here.group : null);
              setOpen(!open);
            }}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <path d={open ? "M6 6l12 12M18 6L6 18" : "M4 7h16M4 12h16M4 17h16"} />
            </svg>
            <span className="sr-only sm:not-sr-only">{open ? t.nav.closeMenu : t.nav.menu}</span>
          </button>}
        </nav>

      </div>

      {!admin && <nav ref={menuRef} aria-label={t.nav.primary} className={`border-t border-sea-800/70 ${open ? "" : "max-lg:border-t-0"}`}>
        {open && search("menu-search", "px-4 pt-3 lg:hidden")}
        <ul
          id={menuId}
          className={`${open ? "flex" : "hidden"} mx-auto max-w-6xl flex-col px-2 py-2 lg:flex lg:flex-row lg:gap-x-1 lg:py-1.5`}
        >
          <li className="lg:hidden">
            <Link href={href(locale)} aria-current={pathname === `/${locale}/` || pathname === `/${locale}` ? "page" : undefined} className={topItem}>
              {t.nav.home}
            </Link>
          </li>
          {mainNav.map((entry) => {
            if (!("group" in entry)) {
              if (entry.only === "islander" && !islander) return null;
              return (
                <li key={entry.slug}>
                  <Link href={href(locale, entry.slug)} aria-current={isActive(entry.slug) ? "page" : undefined} className={entry.nav === "islander" ? `${topItem} whitespace-nowrap` : topItem}>
                    {entry.nav === "islander" && <IslandMark className="-my-1 mr-2 inline-block h-7 w-7 align-middle" />}
                    {label(entry.nav)}
                  </Link>
                </li>
              );
            }
            const shown = entry.items.filter((item) => (item.only !== "radio" || radio) && (item.only !== "donate" || donations?.charity) && pageOpen(item.slug, markets));
            if (!shown.length) return null;
            const items = byLabel(shown, (item) => label(item.nav), locale);
            const expanded = group === entry.group;
            const current = items.some((item) => isActive(item.slug));
            const panelId = `${menuId}-${entry.group}`;
            return (
              <li key={entry.group} className="relative">
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={panelId}
                  onClick={() => setGroup(expanded ? null : entry.group)}
                  className={`${topItem} flex w-full items-center justify-between gap-1.5 lg:w-auto ${current ? "lg:bg-sun-400 lg:text-sea-900 lg:hover:bg-sun-300" : ""} ${expanded && !current ? "lg:bg-sea-800" : ""}`}
                >
                  {t.nav[entry.group]}
                  <svg aria-hidden="true" viewBox="0 0 24 24" className={`h-4 w-4 transition-transform motion-reduce:transition-none ${expanded ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M6 9l6 6 6-6" />
                  </svg>
                </button>
                <ul
                  id={panelId}
                  className={`${expanded ? "block" : "hidden"} mb-1 ml-4 border-l-2 border-sea-700 pl-2 lg:absolute lg:left-0 lg:top-full lg:z-40 lg:mb-0 lg:ml-0 lg:mt-2 lg:min-w-56 lg:rounded-2xl lg:border-0 lg:bg-white lg:p-2 lg:text-sea-900 lg:shadow-xl`}
                >
                  {items.map((item) => (
                    <li key={item.slug} className={item.only === "phone" ? "lg:hidden" : undefined}>
                      {item.nav === "myGuide" ? (
                        <GuideLink locale={locale} t={t} onMenu />
                      ) : (
                        <Link
                          href={href(locale, item.slug)}
                          aria-current={isActive(item.slug) ? "page" : undefined}
                          className="block rounded-full px-4 py-2 font-semibold hover:bg-sea-800 aria-[current=page]:bg-sun-400 aria-[current=page]:text-sea-900 lg:whitespace-nowrap lg:rounded-xl lg:hover:bg-sea-100"
                        >
                          {label(item.nav)}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ul>
      </nav>}
    </header>
  );
}
