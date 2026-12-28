"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { buttonPrimary, buttonSecondary } from "@/components/admin/ui";
import { Notice } from "@/components/auth/field";
import { BusinessEditor, type ListedDetails } from "@/components/business/editor";
import { useSiteState } from "@/components/site-state";
import { format, type Dictionary, type Locale } from "@/lib/i18n";
import { href } from "@/lib/routes";
import { getSupabase } from "@/lib/supabase/client";

/** The listing we made for a business that hasn't joined; null if it has gone or the business is here already. */
function useListing(slug: string): ListedDetails | null | undefined {
  const [listing, setListing] = useState<ListedDetails | null | undefined>(undefined);
  useEffect(() => {
    let active = true;
    void getSupabase()!.from("organisations").select("name, category_id, locality_id, address_text, website")
      .eq("slug", slug).eq("unclaimed", true).maybeSingle()
      .then(({ data }) => active && setListing(data as ListedDetails | null));
    return () => {
      active = false;
    };
  }, [slug]);
  return listing;
}

/** For someone who isn't signed in: what happens next, from making an account to the page going live. */
export function JoinSteps({ slug, locale, t }: { slug: string; locale: Locale; t: Dictionary }) {
  const { signupApproval } = useSiteState();
  const listing = useListing(slug);
  const j = t.listings.join;
  if (listing === undefined) return <p className="text-slate-600">{t.admin.common.loading}</p>;
  return (
    <section className="rounded-xl bg-white p-6 shadow-sm" data-join-steps>
      <h2 className="text-2xl font-bold text-sea-900">{listing ? format(j.title, { name: listing.name }) : j.titleAny}</h2>
      <ol className="mt-3 list-decimal space-y-2 pl-5 text-slate-800">
        <li>{signupApproval ? j.accountApproval : j.account}</li>
        <li>{j.details}</li>
        <li>{j.approve}</li>
      </ol>
      <div className="mt-5 flex flex-wrap gap-3">
        <Link href={href(locale, "account/sign-up")} className={buttonPrimary}>{j.signUp}</Link>
        <Link href={`${href(locale, "account/sign-in")}?listing=${encodeURIComponent(slug)}`} className={buttonSecondary}>{j.signIn}</Link>
      </div>
    </section>
  );
}

/** For a member: the new business form, started with what we already list. */
export function JoinFromListing({ slug, uid, locale, t }: { slug: string; uid: string; locale: Locale; t: Dictionary }) {
  const listing = useListing(slug);
  const [held, setHeld] = useState<boolean | undefined>(undefined);
  useEffect(() => {
    let active = true;
    void getSupabase()!.from("signup_approvals").select("state").eq("user_id", uid).neq("state", "approved").maybeSingle()
      .then(({ data }) => active && setHeld(Boolean(data)));
    return () => {
      active = false;
    };
  }, [uid]);
  if (listing === undefined || held === undefined) return <p className="text-slate-600">{t.admin.common.loading}</p>;
  // The notice at the top of every page says where their account stands.
  if (held) return <Notice tone="info">{t.listings.join.held}</Notice>;
  return <BusinessEditor locale={locale} t={t} listed={listing ?? undefined} />;
}
