"use client";

import Link from "next/link";
import { MarketText } from "@/components/marketplace/market-open";
import { useSiteState } from "@/components/site-state";
import type { Dictionary, Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { signUpsOpen } from "@/lib/site-state";

/** The closing invitation: register interest before launch, join once sign-up is open. */
export function JoinBand({ locale, t }: { locale: Locale; t: Dictionary }) {
  const open = signUpsOpen(useSiteState().stage);
  const h = t.home;
  return (
    <div data-join-band={open ? "join" : "interest"}>
      <h2 className="text-4xl font-semibold text-white drop-shadow sm:text-5xl">{open ? h.joinTitle : h.registerInterestTitle}</h2>
      <p className="mt-3 max-w-2xl text-lg text-sea-50 drop-shadow">{open ? <MarketText t={t} text="join" /> : h.registerInterestBody}</p>
      <Link
        href={href(locale, open ? "account/sign-up" : "register-interest")}
        className="mt-6 inline-block rounded-full bg-sun-400 px-6 py-3 text-lg font-bold text-sea-900 shadow-lg hover:bg-sun-300"
      >
        {open ? h.joinCta : h.registerInterestCta}
      </Link>
    </div>
  );
}
