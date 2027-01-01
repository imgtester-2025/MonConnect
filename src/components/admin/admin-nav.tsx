"use client";

import Link from "next/link";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { CountBadge } from "@/components/admin/ui";
import { adminPath, visibleGroups, type AdminSection } from "@/lib/admin/access";
import type { Role } from "@/lib/auth/permissions";
import { type Dictionary, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";

const icons: Record<AdminSection, string> = {
  dashboard: "M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z",
  members: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-4 3-6 6.5-6s6.5 2 6.5 6M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.5c2.3.8 3.5 2.8 3.5 5.5",
  moderation: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM8.5 12l2.5 2.5 4.5-5",
  bot: "M5 9h14v10H5zM12 9V5M12 5h.01M9 13.5h.01M15 13.5h.01M9.5 16.5h5M2.5 12.5v3M21.5 12.5v3",
  commercial: "M4 9l1.5-5h13L20 9M4 9h16M5.5 9v11h13V9M10 20v-6h4v6",
  prospects: "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5L21 21",
  communities: "M3 20V10l5-4 5 4v10zM13 20h8v-8l-4-3-4 3M8 20v-5",
  news: "M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2h-1M7.5 9h6M7.5 12.5h6M7.5 16h4",
  jobs: "M4 8h16v11H4zM9 8V5h6v3M4 13h16M12 12v2",
  places: "M12 21c4.5-5 7-8.3 7-11.5a7 7 0 0 0-14 0C5 12.7 7.5 16 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  travel: "M5 4h14v13H5zM5 11h14M7.5 17v3M16.5 17v3M8.5 14h.01M15.5 14h.01",
  radio: "M4 9h16v11H4zM7 9l10-5M8.5 17a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM14.5 13H17M14.5 16.5H17",
  themes: "M12 3a9 9 0 1 0 0 18c1.5 0 2-1 1.5-2-.7-1.5.2-3 2-3H18a3 3 0 0 0 3-3c0-5.5-4-10-9-10zM7.5 12h.01M10 7.5h.01M15 7.5h.01",
  menu: "M4 6h16M4 12h10M4 18h7M18 11v8M15.5 16.5L18 19l2.5-2.5",
  reviews: "M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z",
  messages: "M4 5h16v11H9l-5 4z",
  feedback: "M12 3.5a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3.5zM9.5 19.5h5",
  pass: "M3 6h18v12H3zM3 10h18M6.5 14.5h4",
  interest: "M4 6h16v12H4zM4 7l8 6 8-6",
  settings: "M4 7h9M17 7h3M4 17h3M11 17h9M15 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM9 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  launch: "M12 3v9M7 6.3a8 8 0 1 0 10 0",
  visitors: "M4 20h16M6.5 20v-6M12 20V5M17.5 20v-9",
  audit: "M12 21a9 9 0 1 0-9-9M3 6v6h6M12 7.5V12l3 2",
};

interface MenuProps {
  locale: Locale;
  t: Dictionary;
  roles: readonly Role[];
  isMainAdmin: boolean;
  section: AdminSection;
  waiting: Partial<Record<AdminSection, number>>;
}

/** Every admin page: two columns on a phone so the whole menu fits one screen, one column beside the page on wide screens. */
function MenuList({ locale, t, roles, isMainAdmin, section, waiting, onPick }: MenuProps & { onPick?: () => void }) {
  const a = t.admin;
  const id = useId();
  const item = (s: AdminSection) => (
    <li key={s}>
      <Link
        href={href(locale, adminPath(s))}
        aria-current={s === section ? "page" : undefined}
        onClick={onPick}
        className="flex min-h-11 items-center gap-2 rounded-md px-2 py-1 text-sm font-semibold leading-tight text-slate-700 hover:bg-sea-100 hover:text-sea-900 aria-[current=page]:bg-sea-900 aria-[current=page]:text-white lg:min-h-8 lg:gap-2.5 lg:px-3"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-[1.125rem] w-[1.125rem] shrink-0 opacity-75" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d={icons[s]} />
        </svg>
        <span className="min-w-0">{a.nav[s]}</span>
        <CountBadge count={waiting[s] ?? 0} t={t} className="ml-auto" />
      </Link>
    </li>
  );
  return (
    <>
      <ul>{item("dashboard")}</ul>
      {visibleGroups(roles, isMainAdmin).map((g) => (
        <div key={g.key} className="mt-2 lg:mt-3">
          <h2 id={`${id}-${g.key}`} className="px-2 py-0.5 font-sans text-xs font-bold tracking-normal text-slate-600 lg:px-3">{a.navGroups[g.key]}</h2>
          <ul aria-labelledby={`${id}-${g.key}`} className="grid grid-cols-2 gap-x-2 lg:block">{g.sections.map(item)}</ul>
        </div>
      ))}
    </>
  );
}

/** The menu beside the page, on wide screens. */
export function AdminSidebar(props: MenuProps) {
  const a = props.t.admin;
  return (
    <div className="hidden w-60 shrink-0 border-r border-slate-200 bg-white lg:block">
      <nav aria-label={a.navGroups.menu} className="sticky top-0 max-h-screen overflow-y-auto px-3 py-4">
        <p className="px-3 pb-2 font-display text-lg font-semibold text-sea-900">{a.title}</p>
        <MenuList {...props} />
      </nav>
    </div>
  );
}

/** The menu button in the top bar, on phones. The menu opens over the page, under the bar. */
export function AdminMenuButton(props: MenuProps) {
  const { t, waiting } = props;
  const [open, setOpen] = useState(false);
  const id = useId();
  const [top, setTop] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const total = Object.values(waiting).reduce((sum, n) => sum + n, 0);

  useLayoutEffect(() => {
    if (!open) return;
    // The menu fills the screen below the bar, which sits lower down until the page is scrolled past the site's header.
    const place = () => setTop(button.current?.closest("[data-admin-bar]")?.getBoundingClientRect().bottom ?? 0);
    place();
    window.addEventListener("resize", place);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("resize", place);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="lg:hidden">
      <button ref={button} type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} data-admin-menu
        className="relative flex h-12 w-12 items-center justify-center rounded-md text-sea-900 hover:bg-sea-100">
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round">
          <path d={open ? "M6 6l12 12M18 6L6 18" : "M4 7h16M4 12h16M4 17h16"} />
        </svg>
        <span className="sr-only">{open ? t.admin.menuClose : t.admin.menuOpen}</span>
        {!open && <CountBadge count={total} t={t} className="absolute right-0 top-0.5" />}
      </button>
      <div id={id} hidden={!open} style={{ top }} data-admin-menu-open={open || undefined} className="fixed inset-x-0 bottom-0 bg-sea-950/50" onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
        <nav aria-label={t.admin.navGroups.menu} data-admin-menu-list className="max-h-full overflow-y-auto overscroll-contain border-b border-slate-200 bg-white px-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-1 shadow-lg">
          <MenuList {...props} onPick={() => setOpen(false)} />
        </nav>
      </div>
    </div>
  );
}
