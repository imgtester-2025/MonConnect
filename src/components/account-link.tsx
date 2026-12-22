"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useUnreadMessages } from "@/components/messages/use-unread";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

export function AccountLink({ locale, t }: { locale: Locale; t: Dictionary }) {
  const [signedIn, setSignedIn] = useState(false);
  const unread = useUnreadMessages(signedIn);
  const total = unread ? unread.market + unread.team : 0;

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSignedIn(Boolean(data.session)));
    const { data } = supabase.auth.onAuthStateChange((_event, session) => setSignedIn(Boolean(session)));
    return () => data.subscription.unsubscribe();
  }, []);

  return (
    <>
      {signedIn && (
        <Link
          href={href(locale, "account/messages")}
          aria-label={total ? format(t.support.headerUnread, { count: total }) : t.support.headerLink}
          className="relative inline-flex items-center gap-1.5 rounded-full px-2 py-1.5 hover:bg-sea-800"
          data-messages-link
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
            <path d="M4 5h16v11H9l-5 4z" />
          </svg>
          <span className="hidden sm:inline">{t.support.headerLink}</span>
          {total > 0 && (
            <span className="absolute -right-0.5 -top-0.5 min-w-5 rounded-full bg-coral-500 px-1.5 text-center text-xs font-bold leading-5 text-white" data-unread-badge>
              {total > 99 ? "99+" : total}
            </span>
          )}
        </Link>
      )}
      <Link
        href={href(locale, signedIn ? "account" : "account/sign-in")}
        className="inline-flex items-center rounded-full border border-sea-700 p-1.5 hover:bg-sea-800 sm:px-3"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 sm:hidden" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.5 3.5-7 8-7s8 2.5 8 7" />
        </svg>
        <span className="sr-only sm:not-sr-only">{signedIn ? t.nav.account : t.nav.signIn}</span>
      </Link>
    </>
  );
}
