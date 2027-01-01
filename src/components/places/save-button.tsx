"use client";

import Link from "next/link";
import { guideLimit, useGuide } from "@/lib/guide";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";

export function Heart({ filled, className = "h-5 w-5" }: { filled: boolean; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className={className} fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round">
      <path d="M12 20.5C5 15.5 3 12 3 8.7A4.7 4.7 0 0 1 12 6.7 4.7 4.7 0 0 1 21 8.7c0 3.3-2 6.8-9 11.8z" />
    </svg>
  );
}

/** Adds a place to My guide, or takes it out. */
export function SaveButton({ id, name, t, className = "" }: { id: string; name: string; t: Dictionary; className?: string }) {
  const { ids, toggle } = useGuide();
  const saved = ids.includes(id);
  const full = !saved && ids.length >= guideLimit;
  const g = t.explore.guide;
  const label = full ? format(g.full, { count: guideLimit }) : format(saved ? g.unsave : g.save, { place: name });
  return (
    <button type="button" aria-pressed={saved} aria-label={label} title={label} disabled={full} onClick={() => toggle(id)} data-save={id}
      className={`flex h-11 w-11 items-center justify-center rounded-full bg-white shadow-md hover:scale-110 disabled:opacity-60 ${saved ? "text-red-600" : "text-sea-900"} ${className}`}>
      <Heart filled={saved} />
    </button>
  );
}

/** The heart in the header, with how many places are saved. With `menuName`, a line in the main menu instead. */
export function GuideLink({ locale, t, menuName, className, children }: { locale: Locale; t: Dictionary; menuName?: string; className?: string; children?: React.ReactNode }) {
  const count = useGuide().ids.length;
  const g = t.explore.guide;
  if (menuName) {
    return (
      <Link href={href(locale, "my-guide")} className={className}>
        {children}<span className="min-w-0">{menuName}{count > 0 && ` (${count})`}</span>
      </Link>
    );
  }
  return (
    <Link href={href(locale, "my-guide")} title={g.nav} aria-label={count ? `${g.nav}: ${count === 1 ? g.countOne : format(g.count, { count })}` : g.nav}
      className="relative hidden h-10 w-10 items-center justify-center rounded-full hover:bg-sea-800 sm:flex" data-guide-link>
      <Heart filled={count > 0} />
      {count > 0 && <span className="absolute right-0 top-0 min-w-4 rounded-full bg-sun-400 px-1 text-center text-[11px] font-bold leading-4 text-sea-900">{count}</span>}
    </Link>
  );
}
