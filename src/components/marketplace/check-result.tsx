"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Notice } from "@/components/auth/field";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { listingOutcome, type BotCategory, type ListingCheck, type MyModeration } from "@/lib/moderation";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

/** Tells a member what the moderation bot made of their listing, and waits with them while it is checked. */
export function CheckResult({ listingId, status, locale, t, onStatus }: {
  listingId: string; status: string; locale: Locale; t: Dictionary; onStatus: (status: string) => void;
}) {
  const supabase = getSupabase();
  const r = t.moderation.result;
  const [check, setCheck] = useState<ListingCheck | null>(null);
  const [waited, setWaited] = useState(false);
  const tell = useRef(onStatus);
  useEffect(() => {
    tell.current = onStatus;
  });

  useEffect(() => {
    if (!supabase || status === "published") return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    // Every few seconds for about two minutes; after that the member finds out from their notifications.
    const look = async (tries: number) => {
      const { data } = await supabase.rpc("my_moderation", { p_listing: listingId });
      if (stopped) return;
      const found = (data as MyModeration | null)?.listing ?? null;
      setCheck(found);
      if (listingOutcome(found)?.kind === "checking") {
        setWaited(true);
        if (tries > 0) timer = setTimeout(() => void look(tries - 1), 6000);
      } else if (found && found.status !== status) {
        tell.current(found.status);
      }
    };
    void look(20);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [supabase, listingId, status]);

  const outcome = status === "published" ? (waited ? { kind: "live" as const } : null) : listingOutcome(check);
  if (!outcome) return null;
  if (outcome.kind === "blocked") {
    return (
      <div data-check="blocked">
        <Notice tone="error">
          <Blocked t={t} locale={locale} category={outcome.category} matched={check?.matched ?? []}
            reason={locale === "cy" ? check?.reason_cy : check?.reason_en} next={outcome.fixable ? r.fix : r.refused} />
        </Notice>
      </div>
    );
  }
  const text = { live: r.approved, checking: r.checking, held: r.held, heldPhotos: r.heldPhotos, heldMember: r.heldMember, heldFirst: r.heldFirst }[outcome.kind];
  return <div data-check={outcome.kind}><Notice tone="info">{text}</Notice></div>;
}

/** Why something was refused, the words found, and where to go from here. */
export function Blocked({ t, locale, category, matched, reason, next }: {
  t: Dictionary; locale: Locale; category: BotCategory; matched: string[]; reason?: string | null; next: string;
}) {
  const r = t.moderation.result;
  return (
    <>
      {format(r.blocked, { category: t.moderation.categories[category] })}{" "}
      {reason ? `${reason} ` : matched.length > 0 ? `${format(t.moderation.member.words, { words: matched.join(", ") })}. ` : ""}
      {next}{" "}
      <Link href={`${href(locale, "account")}#strikes`} className="font-semibold underline">{r.seeStrikes}</Link>
    </>
  );
}

/** The same for an event or a review, which the member still has in front of them. */
export function BlockedPost({ t, locale, category, matched }: { t: Dictionary; locale: Locale; category: BotCategory; matched: string | null }) {
  const r = t.moderation.result;
  return <Blocked t={t} locale={locale} category={category} matched={matched ? [matched] : []} next={category === "swearing" ? r.fix : r.refused} />;
}
