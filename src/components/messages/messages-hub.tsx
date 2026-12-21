"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Inbox } from "@/components/marketplace/inbox";
import { TeamInbox } from "@/components/messages/team-inbox";
import { useUnreadMessages } from "@/components/messages/use-unread";
import type { Dictionary, Locale } from "@/lib/i18n";
import { getSupabase } from "@/lib/supabase/client";

/** Account → Messages: buyer and seller conversations, and conversations with the team. */
export function MessagesHub({ locale, t }: { locale: Locale; t: Dictionary }) {
  const pathname = usePathname();
  const box = useSearchParams().get("box") === "team" ? "team" : "market";
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    void getSupabase()?.auth.getSession().then(({ data }) => setSignedIn(Boolean(data.session)));
  }, []);
  const unread = useUnreadMessages(signedIn);
  const tabs = [
    { key: "market", label: t.support.tabs.market, href: pathname, count: unread?.market ?? 0 },
    { key: "team", label: t.support.tabs.team, href: `${pathname}?box=team`, count: unread?.team ?? 0 },
  ] as const;

  return (
    <>
      <nav aria-label={t.support.headerLink} className="mt-4 flex flex-wrap gap-2">
        {tabs.map((tab) => (
          <Link key={tab.key} href={tab.href} aria-current={box === tab.key ? "page" : undefined} data-messages-tab={tab.key}
            className="inline-flex items-center gap-2 rounded-full border-2 border-sea-900 px-4 py-1.5 font-semibold text-sea-900 hover:bg-sea-50 aria-[current=page]:bg-sea-900 aria-[current=page]:text-white">
            {tab.label}
            {tab.count > 0 && <span className="rounded-full bg-coral-500 px-2 text-xs font-bold leading-5 text-white">{tab.count}</span>}
          </Link>
        ))}
      </nav>
      {box === "team" ? <TeamInbox locale={locale} t={t} /> : <Inbox locale={locale} t={t} />}
    </>
  );
}
