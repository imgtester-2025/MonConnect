"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Dictionary, Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

type Hold = "waiting" | "declined";

/** Tells a signed-in member, on every page, that their account is still to be approved or was turned down. */
export function ApprovalNotice({ locale, t }: { locale: Locale; t: Dictionary }) {
  const [uid, setUid] = useState<string | null>(null);
  const [hold, setHold] = useState<Hold | null>(null);

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) return;
    void supabase.auth.getSession().then(({ data }) => setUid(data.session?.user.id ?? null));
    const { data } = supabase.auth.onAuthStateChange((_event, session) => setUid(session?.user.id ?? null));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    setHold(null);
    if (!uid) return;
    let current = true;
    const load = async () => {
      const { data, error } = await getSupabase()!.from("signup_approvals").select("state").eq("user_id", uid).maybeSingle();
      if (!current || error) return;
      const held = data?.state === "waiting" || data?.state === "declined" ? data.state : null;
      setHold(held);
      // Nobody is held back again once they are in, so stop asking.
      if (!held) window.removeEventListener("focus", load);
    };
    void load();
    // Coming back to the site after being approved clears the notice.
    window.addEventListener("focus", load);
    return () => {
      current = false;
      window.removeEventListener("focus", load);
    };
  }, [uid]);

  if (!hold) return null;
  const a = t.auth.approval;
  return (
    <div role="status" className="border-b-2 border-sun-400 bg-sand-100 px-4 py-2 text-center text-sm font-semibold text-sea-900" data-approval={hold}>
      {a[hold]}{" "}
      <Link className="underline" href={`${href(locale, "account/messages")}?box=team${hold === "waiting" ? "&new=1" : ""}`}>
        {hold === "waiting" ? t.support.contactLink : a.declinedLink}
      </Link>
    </div>
  );
}
