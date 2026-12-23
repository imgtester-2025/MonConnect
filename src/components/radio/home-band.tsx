"use client";

import Link from "next/link";
import { RadioOnly } from "@/components/site-state";
import type { Dictionary, Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";

/** The invitation to listen, on the home page while the Radio section is on. */
export function RadioBand({ locale, t }: { locale: Locale; t: Dictionary }) {
  return (
    <RadioOnly>
      <section aria-labelledby="radio-heading" data-radio-band className="flex flex-wrap items-center gap-x-8 gap-y-5 rounded-3xl bg-teal-700 p-6 text-white shadow-sm sm:p-10">
        <div className="min-w-0 flex-1 basis-72">
          <h2 id="radio-heading" className="text-3xl text-white sm:text-4xl">{t.radio.stationName}</h2>
          <p className="mt-2 text-lg">{t.radio.intro}</p>
        </div>
        <Link href={href(locale, "radio")} className="rounded-full bg-sun-400 px-6 py-3 text-lg font-bold text-sea-900 shadow hover:bg-sun-300">{t.radio.open}</Link>
      </section>
    </RadioOnly>
  );
}
