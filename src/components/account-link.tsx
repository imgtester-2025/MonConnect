"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Dictionary, Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

export function AccountLink({ locale, t }: { locale: Locale; t: Dictionary }) {
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSignedIn(Boolean(data.session)));
    const { data } = supabase.auth.onAuthStateChange((_event, session) => setSignedIn(Boolean(session)));
    return () => data.subscription.unsubscribe();
  }, []);

  return (
    <Link
      href={href(locale, signedIn ? "account" : "account/sign-in")}
      className="rounded-full border border-sea-700 px-3 py-1.5 hover:bg-sea-800"
    >
      {signedIn ? t.nav.account : t.nav.signIn}
    </Link>
  );
}
