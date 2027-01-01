"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { AccountLink } from "@/components/account-link";
import { GuideLink } from "@/components/places/save-button";
import { LanguageLink } from "@/components/language-link";
import { LogoMark } from "@/components/logo";
import { useSiteState } from "@/components/site-state";
import type { Dictionary, Locale } from "@/lib/i18n";
import { entryName, inOrder, isGroup, usualName, type MenuEntry, type MenuGroup, type MenuLink } from "@/lib/menu";
import { pageOpen } from "@/lib/marketplace/open";
import { href, inSection, withBase } from "@/lib/routes";

const topItem = "block wrap-anywhere rounded-full px-4 py-2 text-left font-semibold hover:bg-sea-800 aria-[current=page]:bg-sun-400 aria-[current=page]:text-sea-900";

export function SiteHeader({ locale, t }: { locale: Locale; t: Dictionary }) {
  const pathname = usePathname() ?? `/${locale}/`;
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const { radio, donations, markets, menu } = useSiteState();

  const [group, setGroup] = useState<string | null>(null);
  // A list near the right-hand edge opens towards the left.
  const [leftwards, setLeftwards] = useState(false);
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
  const usual = (nav: string) => usualName(t, nav);
  const name = (entry: MenuEntry) => entryName(entry, locale, usual);
  const shown = (item: MenuLink) => !item.hidden && (item.only !== "radio" || radio) && (item.only !== "donate" || Boolean(donations?.charity)) && pageOpen(item.slug, markets);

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
              const here = menu.find((e): e is MenuGroup => isGroup(e) && e.items.some((i) => isActive(i.slug)));
              setGroup(!open && here ? here.group : null);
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
          className={`${open ? "flex" : "hidden"} mx-auto max-w-6xl flex-col px-2 py-2 lg:flex lg:flex-row lg:flex-wrap lg:gap-x-1 lg:py-1.5`}
        >
          <li className="lg:hidden">
            <Link href={href(locale)} aria-current={pathname === `/${locale}/` || pathname === `/${locale}` ? "page" : undefined} className={topItem}>
              {t.nav.home}
            </Link>
          </li>
          {menu.map((entry) => {
            if (!isGroup(entry)) {
              if (!shown(entry)) return null;
              return (
                <li key={entry.slug} className={entry.only === "phone" ? "lg:hidden" : undefined}>
                  <Link href={href(locale, entry.slug)} aria-current={isActive(entry.slug) ? "page" : undefined} className={topItem}>
                    {name(entry)}
                  </Link>
                </li>
              );
            }
            const items = entry.hidden ? [] : inOrder(entry, locale, usual).filter(shown);
            if (!items.length) return null;
            const expanded = group === entry.group;
            const current = items.some((item) => isActive(item.slug));
            const panelId = `${menuId}-${entry.group}`;
            return (
              <li key={entry.group} className={`relative ${items.every((i) => i.only === "phone") ? "lg:hidden" : ""}`}>
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={panelId}
                  onClick={(e) => {
                    setLeftwards(e.currentTarget.getBoundingClientRect().left + 320 > window.innerWidth);
                    setGroup(expanded ? null : entry.group);
                  }}
                  className={`${topItem} flex w-full items-center justify-between gap-1.5 lg:w-auto ${current ? "lg:bg-sun-400 lg:text-sea-900 lg:hover:bg-sun-300" : ""} ${expanded && !current ? "lg:bg-sea-800" : ""}`}
                >
                  <span className="min-w-0">{name(entry)}</span>
                  <svg aria-hidden="true" viewBox="0 0 24 24" className={`h-4 w-4 shrink-0 transition-transform motion-reduce:transition-none ${expanded ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M6 9l6 6 6-6" />
                  </svg>
                </button>
                <ul
                  id={panelId}
                  className={`${expanded ? "block" : "hidden"} mb-1 ml-4 border-l-2 border-sea-700 pl-2 lg:absolute ${leftwards ? "lg:right-0" : "lg:left-0"} lg:top-full lg:z-40 lg:mb-0 lg:ml-0 lg:mt-2 lg:min-w-56 lg:rounded-2xl lg:border-0 lg:bg-white lg:p-2 lg:text-sea-900 lg:shadow-xl`}
                >
                  {items.map((item) => (
                    <li key={item.slug} className={item.only === "phone" ? "lg:hidden" : undefined}>
                      {item.nav === "myGuide" ? (
                        <GuideLink locale={locale} t={t} menuName={name(item)} />
                      ) : (
                        <Link
                          href={href(locale, item.slug)}
                          aria-current={isActive(item.slug) ? "page" : undefined}
                          className="block rounded-full px-4 py-2 font-semibold wrap-anywhere hover:bg-sea-800 aria-[current=page]:bg-sun-400 aria-[current=page]:text-sea-900 lg:whitespace-nowrap lg:rounded-xl lg:hover:bg-sea-100"
                        >
                          {name(item)}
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
