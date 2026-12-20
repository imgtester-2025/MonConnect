import Link from "next/link";
import type { Dictionary, Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";

/** Persistent banner shown on every page of the demonstration build (spec §11.1). */
export function DemoBanner({ locale, t }: { locale: Locale; t: Dictionary }) {
  return (
    <div role="note" className="bg-amber-100 text-amber-950 border-b border-amber-300">
      <p className="mx-auto max-w-6xl px-4 py-2 text-sm">
        <span className="mr-2 inline-block rounded bg-amber-900 px-1.5 py-0.5 text-xs font-bold uppercase tracking-wide text-amber-50">
          {t.demo.badge}
        </span>
        {t.demo.banner}{" "}
        <Link className="font-semibold underline" href={href(locale, "about-demo")}>
          {t.demo.learnMore}
        </Link>
      </p>
    </div>
  );
}
