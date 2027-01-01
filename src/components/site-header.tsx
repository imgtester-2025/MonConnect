"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { AccountLink } from "@/components/account-link";
import { GuideLink } from "@/components/places/save-button";
import { LanguageLink } from "@/components/language-link";
import { MenuIcon } from "@/components/menu-icon";
import { LogoMark } from "@/components/logo";
import { IslandMark } from "@/components/magazine/island-mark";
import { useSiteState } from "@/components/site-state";
import type { Dictionary, Locale } from "@/lib/i18n";
import { entryName, groupPhoto, inOrder, isGroup, usualName, type MenuEntry, type MenuGroup, type MenuLink } from "@/lib/menu";
import { pageOpen } from "@/lib/marketplace/open";
import { photos, photoSrc } from "@/lib/photos";
import { href, inSection, withBase } from "@/lib/routes";

const topItem = "block wrap-anywhere rounded-full px-4 py-2 lg:max-xl:px-3 text-left font-semibold hover:bg-sea-800 aria-[current=page]:bg-sun-400 aria-[current=page]:text-sea-900";
const panelItem = "flex min-h-12 items-center gap-3 rounded-xl px-2 py-1.5 font-semibold leading-tight wrap-anywhere hover:bg-sea-800 aria-[current=page]:bg-sun-400 aria-[current=page]:text-sea-900 lg:py-2 lg:hover:bg-sea-100 lg:aria-[current=page]:bg-sun-300";

export function SiteHeader({ locale, t }: { locale: Locale; t: Dictionary }) {
  const pathname = usePathname() ?? `/${locale}/`;
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const { radio, donations, markets, menu, islander } = useSiteState();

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
  const usual = (nav: string) => usualName(t, nav);
  const name = (entry: MenuEntry) => entryName(entry, locale, usual);
  const shown = (item: MenuLink) => !item.hidden && (item.only !== "radio" || radio) && (item.only !== "donate" || Boolean(donations?.charity)) && (item.only !== "islander" || islander) && pageOpen(item.slug, markets);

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

      {!admin && <nav ref={menuRef} aria-label={t.nav.primary} className={`relative border-t border-sea-800/70 ${open ? "" : "max-lg:border-t-0"}`}>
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
                    {entry.nav === "islander" && <IslandMark className="-my-1 mr-2 inline-block h-7 w-7 align-middle" />}
                    {name(entry)}
                  </Link>
                </li>
              );
            }
            const items = entry.hidden ? [] : inOrder(entry, locale, usual).filter(shown);
            if (!items.length) return null;
            const expanded = group === entry.group;
            const current = items.some((item) => isActive(item.slug));
            const photoKey = groupPhoto(entry);
            const photo = photoKey === "none" ? null : photos[photoKey];
            const panelId = `${menuId}-${entry.group}`;
            return (
              <li key={entry.group} className={items.every((i) => i.only === "phone") ? "lg:hidden" : undefined}>
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={panelId}
                  onClick={() => setGroup(expanded ? null : entry.group)}
                  className={`${topItem} flex w-full items-center justify-between gap-1.5 lg:w-auto ${current ? "lg:bg-sun-400 lg:text-sea-900 lg:hover:bg-sun-300" : ""} ${expanded && !current ? "lg:bg-sea-800" : ""}`}
                >
                  <span className="min-w-0">{name(entry)}</span>
                  <svg aria-hidden="true" viewBox="0 0 24 24" className={`h-4 w-4 shrink-0 transition-transform motion-reduce:transition-none ${expanded ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M6 9l6 6 6-6" />
                  </svg>
                </button>
                {/* On wide screens a panel across the page; on phones a list under the group's name. */}
                <div id={panelId} data-menu-panel className={`${expanded ? "block" : "hidden"} lg:absolute lg:inset-x-0 lg:top-full lg:z-40 lg:border-b-4 lg:border-sun-400 lg:bg-white lg:text-sea-900 lg:shadow-xl`}>
                  <div className="mx-auto flex max-w-6xl gap-8 lg:px-4 lg:py-6">
                    <ul className={`mb-2 ml-3 min-w-0 grow lg:m-0 lg:grid lg:content-start lg:gap-x-4 lg:gap-y-1 ${photo ? "lg:grid-cols-2 xl:grid-cols-3" : "lg:grid-cols-3 xl:grid-cols-4"}`}>
                      {items.map((item) => (
                        <li key={item.slug} className={item.only === "phone" ? "lg:hidden" : undefined}>
                          {item.nav === "myGuide" ? (
                            <GuideLink locale={locale} t={t} menuName={name(item)} className={panelItem}><MenuIcon nav={item.nav} /></GuideLink>
                          ) : (
                            <Link href={href(locale, item.slug)} aria-current={isActive(item.slug) ? "page" : undefined} className={panelItem}>
                              <MenuIcon nav={item.nav} /><span className="min-w-0">{name(item)}</span>
                            </Link>
                          )}
                        </li>
                      ))}
                    </ul>
                    {photo && photoKey !== "none" && (
                      <figure className="hidden w-72 shrink-0 lg:block" data-menu-photo={photoKey}>
                        {/* eslint-disable-next-line @next/next/no-img-element -- static export: images are pre-sized files. Lazy, so phones and closed groups never fetch it. */}
                        <img src={photoSrc(photoKey, 960)} alt="" loading="lazy" decoding="async" className="h-40 w-full rounded-xl object-cover" style={{ objectPosition: photo.position }} />
                        <figcaption className="mt-1.5 text-xs text-slate-600">
                          <span className="font-semibold text-sea-900">{photo.place[locale]}</span> · {t.photos.photo}:{" "}
                          <a className="underline" href={photo.sourceUrl} target="_blank" rel="noopener noreferrer">{photo.author}</a> ·{" "}
                          <a className="underline" href={photo.licenseUrl} target="_blank" rel="license noopener noreferrer">{photo.license}</a>
                        </figcaption>
                      </figure>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </nav>}
    </header>
  );
}
