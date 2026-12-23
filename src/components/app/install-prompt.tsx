"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { Dictionary, Locale } from "@/lib/i18n";
import {
  INSTALL_DISMISSED_KEY,
  INSTALL_VIEWS_KEY,
  isIosSafari,
  promptSuppressedOn,
  shouldOfferInstall,
} from "@/lib/install";
import { href, withBase } from "@/lib/routes";
import { isStandalone, useInstall } from "./use-install";

function readNumber(key: string): number | null {
  try {
    const v = window.localStorage.getItem(key);
    return v === null ? null : Number(v) || 0;
  } catch {
    return null;
  }
}

/**
 * A small card at the foot of the screen offering to add Hello Anglesey to the home screen.
 * Chrome and Android get the browser's own install dialog; Safari on iPhone and iPad gets the
 * two-tap instructions, because Apple offers no install button to websites.
 */
export function InstallPrompt({ locale, t }: { locale: Locale; t: Dictionary["app"] }) {
  const pathname = usePathname();
  const { canPrompt, justInstalled, install } = useInstall();
  const [eligible, setEligible] = useState(false);
  const [ios, setIos] = useState(false);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    if (isStandalone()) return;
    let views = 0;
    try {
      views = (readNumber(INSTALL_VIEWS_KEY) ?? 0) + 1;
      window.localStorage.setItem(INSTALL_VIEWS_KEY, String(views));
    } catch {
      return; // Storage blocked: never nag someone we can't remember saying "Not now".
    }
    setIos(isIosSafari(navigator.userAgent, navigator.maxTouchPoints));
    setEligible(
      !promptSuppressedOn(pathname) &&
        shouldOfferInstall({ views, dismissedAt: readNumber(INSTALL_DISMISSED_KEY), now: Date.now() }),
    );
  }, [pathname]);

  const dismiss = () => {
    try {
      window.localStorage.setItem(INSTALL_DISMISSED_KEY, String(Date.now()));
    } catch {
      /* the card still closes for this visit */
    }
    setHidden(true);
  };

  if (hidden || justInstalled || !eligible || !(canPrompt || ios)) return null;

  return (
    <aside
      aria-labelledby="install-title"
      className="fixed inset-x-3 bottom-3 z-40 mx-auto max-w-md rounded-3xl border-2 border-sea-900 bg-white p-4 shadow-lg sm:inset-x-auto sm:right-4"
      style={{ marginBottom: "env(safe-area-inset-bottom)" }}
    >
      <div className="flex items-start gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={withBase("/icons/icon-192.png")} alt="" width={48} height={48} className="h-12 w-12 flex-none rounded-2xl" />
        <div className="min-w-0 flex-1">
          <h2 id="install-title" className="font-display text-lg font-semibold leading-tight text-sea-900">{t.prompt.title}</h2>
          <p className="mt-1 text-sm text-slate-700">{ios && !canPrompt ? t.prompt.iosBody : t.prompt.body}</p>
        </div>
        <button type="button" onClick={dismiss} aria-label={t.prompt.close} className="-mr-1 -mt-1 rounded-full p-2 text-slate-500 hover:bg-sea-50">
          <svg aria-hidden="true" viewBox="0 0 20 20" className="h-5 w-5"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        </button>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {canPrompt ? (
          <button
            type="button"
            onClick={async () => {
              if (await install()) setHidden(true);
            }}
            className="rounded-full bg-sun-400 px-5 py-2 font-display font-semibold text-sea-900 hover:bg-sun-300"
          >
            {t.prompt.install}
          </button>
        ) : (
          <Link href={href(locale, "app")} className="rounded-full bg-sun-400 px-5 py-2 font-display font-semibold text-sea-900 hover:bg-sun-300">
            {t.prompt.howTo}
          </Link>
        )}
        <button type="button" onClick={dismiss} className="rounded-full px-4 py-2 font-semibold text-sea-900 hover:bg-sea-50">
          {t.prompt.notNow}
        </button>
      </div>
    </aside>
  );
}
