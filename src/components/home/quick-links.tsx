"use client";

import Link from "next/link";
import { useSiteState } from "@/components/site-state";
import { quickLinks, quickStandIns } from "@/lib/home";
import type { Dictionary, Locale } from "@/lib/i18n";
import { pageOpen } from "@/lib/marketplace/open";
import { href } from "@/lib/routes";

const icons: Record<(typeof quickLinks | typeof quickStandIns)[number]["key"], string> = {
  travel: "M6 4h12a2 2 0 0 1 2 2v11H4V6a2 2 0 0 1 2-2zM4 11h16M7 17v3M17 17v3M8 14h.01M16 14h.01",
  whatsOn: "M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM4 10h16M8 3v4M16 3v4M8 14h3M8 17h6",
  freebay: "M4 9h16v4H4zM6 13v7h12v-7M12 9v11M12 9c-5 0-6-5-3-5 2 0 3 5 3 5zM12 9c5 0 6-5 3-5-2 0-3 5-3 5z",
  forSale: "M4 12V4h8l8 8-8 8zM8.5 8.5h.01",
  jobs: "M4 8h16v11H4zM9 8V5h6v3M4 13h16",
  business: "M5 4h14l2 5a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0zM5 12v8h14v-8M10 20v-5h4v5",
};

/** The four things people use most, one tap on the opening photograph. */
export function QuickLinks({ locale, t }: { locale: Locale; t: Dictionary }) {
  const q = t.home.quick;
  const { markets } = useSiteState();
  const links = quickLinks.map((l) => (pageOpen(l.slug, markets) ? l : quickStandIns.find((s) => pageOpen(s.slug, markets))!));
  return (
    <nav aria-label={q.label} className="mt-5 sm:mt-6" data-quick-links>
      <ul className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {links.map(({ key, slug }) => (
          <li key={key}>
            <Link href={href(locale, slug)}
              className="group flex h-full items-center gap-3 rounded-2xl bg-white p-3 shadow-lg ring-1 ring-slate-200 transition hover:-translate-y-0.5 hover:ring-2 hover:ring-teal-600 max-[359px]:gap-2 max-[359px]:p-2.5 sm:p-4">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-sun-400 text-sea-900 max-[359px]:size-9 sm:size-14">
                <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6 sm:size-8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d={icons[key]} />
                </svg>
              </span>
              <span className="min-w-0">
                <span className="block font-display text-lg font-semibold leading-tight text-sea-900 group-hover:underline max-[359px]:text-base max-[359px]:leading-tight sm:text-xl">{q[key].title}</span>
                <span className="mt-0.5 hidden text-sm text-slate-700 sm:block">{q[key].body}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
